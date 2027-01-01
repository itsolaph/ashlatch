// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface INonfungiblePositionManager {
    struct CollectParams {
        uint256 tokenId;
        address recipient;
        uint128 amount0Max;
        uint128 amount1Max;
    }

    function positions(uint256 tokenId)
        external
        view
        returns (
            uint96 nonce,
            address operator,
            address token0,
            address token1,
            uint24 fee,
            int24 tickLower,
            int24 tickUpper,
            uint128 liquidity,
            uint256 feeGrowthInside0LastX128,
            uint256 feeGrowthInside1LastX128,
            uint128 tokensOwed0,
            uint128 tokensOwed1
        );

    function ownerOf(uint256 tokenId) external view returns (address);

    function transferFrom(address from, address to, uint256 tokenId) external;

    function collect(CollectParams calldata params) external payable returns (uint256 amount0, uint256 amount1);
}

interface IEoaPolicy {
    function isEoaSignDisabled(address account) external view returns (bool);
}

interface IPQSBT {
    function balanceOf(address owner) external view returns (uint256);
}

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
}

/// @title Ashlatch
/// @notice Immutable, zero-admin, zero-ecrecover post-quantum Uniswap V3 LP Burn-and-Earn & Term-Latch on X Layer.
/// @dev Principal is permanently burned (unlockTime == 0) or term-locked under an SLH-DSA-SHA2-128s (FIPS 205)
///      32-byte cold root key verified by X Layer's native precompile (0x786C...0101). Trading fee harvests
///      are authorized by an ML-DSA-65 (FIPS 204) hot key verified by X Layer's native precompile (0x786C...0100),
///      allowing permissionless relaying to any fresh recipient even after EoaPolicy disables ECDSA.
contract Ashlatch {
    /// @notice X Layer native ML-DSA-65 (FIPS 204) verifier precompile: input = pk(1952) || sig(3309) || msg.
    address public constant ML_DSA_PRECOMPILE = 0x786C617965720000000000000000000000000100;

    /// @notice X Layer native SLH-DSA-SHA2-128s (FIPS 205) verifier precompile: input = pk(32) || msg(32) || sig(7856).
    address public constant SLH_DSA_PRECOMPILE = 0x786C617965720000000000000000000000000101;

    uint256 public constant ML_DSA_PK_LEN = 1952;
    uint256 public constant ML_DSA_SIG_LEN = 3309;
    uint256 public constant SLH_DSA_SIG_LEN = 7856;

    /// @notice Protocol cut on harvested LP fees: 5.00% standard, 2.50% for PQSBT / EoaPolicy-upgraded creators.
    uint16 public constant STANDARD_FEE_BPS = 500;
    uint16 public constant PQ_VERIFIED_FEE_BPS = 250;
    uint16 public constant BPS_DENOMINATOR = 10_000;

    bytes32 public constant DOMAIN_LOCK_POP = keccak256("ASHLATCH_V1_LOCK_POP");
    bytes32 public constant DOMAIN_HARVEST = keccak256("ASHLATCH_V1_HARVEST");
    bytes32 public constant DOMAIN_ROTATE_HARVEST = keccak256("ASHLATCH_V1_ROTATE_HARVEST");
    bytes32 public constant DOMAIN_EXTEND_LOCK = keccak256("ASHLATCH_V1_EXTEND_LOCK");
    bytes32 public constant DOMAIN_BURN_FOREVER = keccak256("ASHLATCH_V1_BURN_FOREVER");
    bytes32 public constant DOMAIN_WITHDRAW = keccak256("ASHLATCH_V1_WITHDRAW");
    bytes32 public constant DOMAIN_TREASURY_SWEEP = keccak256("ASHLATCH_V1_TREASURY_SWEEP");

    INonfungiblePositionManager public immutable positionManager;
    IEoaPolicy public immutable eoaPolicy;
    IPQSBT public immutable pqsbt;
    bytes32 public immutable treasurySlhPk;

    struct Lock {
        bytes32 slhPk;
        bytes32 mlDsaPkHash;
        address locker;
        uint64 lockedAt;
        uint64 unlockTime; // 0 = permanently burned principal; >0 = term-latch unlock timestamp
        uint16 feeBps;
        bool pqVerifiedAtLock;
        bool active;
        address token0;
        address token1;
        uint24 poolFee;
    }

    mapping(uint256 tokenId => Lock) private _locks;
    mapping(uint256 tokenId => uint64) public nonces; // Monotonic across re-locks; never reset.
    mapping(address token => uint256) public protocolFees;

    // O(1) swap-and-pop active lock set for zero-indexer on-chain enumeration
    uint256[] private _activeTokenIds;
    mapping(uint256 tokenId => uint256 indexPlusOne) private _activeIndexPlusOne;

    uint64 public treasuryNonce;
    uint256 private _reentrancyLock = 1;

    event PositionLocked(
        uint256 indexed tokenId,
        address indexed locker,
        bytes32 indexed slhPk,
        bytes32 mlDsaPkHash,
        uint64 unlockTime,
        uint16 feeBps,
        bool pqVerifiedAtLock,
        address token0,
        address token1,
        uint24 poolFee,
        uint64 nonce
    );

    event FeesHarvested(
        uint256 indexed tokenId,
        address indexed recipient,
        address token0,
        uint256 payout0,
        uint256 protocolCut0,
        address token1,
        uint256 payout1,
        uint256 protocolCut1,
        uint64 nonce
    );

    event HarvestKeyRotated(
        uint256 indexed tokenId, bytes32 indexed oldMlDsaPkHash, bytes32 indexed newMlDsaPkHash, uint64 nonce
    );

    event LockExtended(uint256 indexed tokenId, uint64 oldUnlockTime, uint64 newUnlockTime, uint64 nonce);

    event PositionBurnedForever(uint256 indexed tokenId, uint64 previousUnlockTime, uint64 nonce);

    event PositionWithdrawn(uint256 indexed tokenId, address indexed recipient, uint64 nonce);

    event ProtocolFeesSwept(address indexed token, address indexed recipient, uint256 amount, uint64 nonce);

    error ZeroAddress();
    error ZeroKey();
    error SignatureExpired();
    error AlreadyLocked();
    error NotLocked();
    error ZeroLiquidity();
    error InvalidUnlockTime();
    error PermanentLock();
    error LockNotExpired();
    error InvalidMlDsaKeyLength();
    error MlDsaKeyMismatch();
    error InvalidMlDsaSigLength();
    error InvalidSlhDsaSigLength();
    error InvalidPostQuantumSignature();
    error NothingToHarvest();
    error ZeroHarvestBounds();
    error TransferFailed();
    error CustodyCheckFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (_reentrancyLock != 1) revert Reentrancy();
        _reentrancyLock = 2;
        _;
        _reentrancyLock = 1;
    }

    constructor(address _positionManager, address _eoaPolicy, address _pqsbt, bytes32 _treasurySlhPk) {
        if (_positionManager == address(0)) revert ZeroAddress();
        if (_treasurySlhPk == bytes32(0)) revert ZeroKey();
        positionManager = INonfungiblePositionManager(_positionManager);
        eoaPolicy = IEoaPolicy(_eoaPolicy);
        pqsbt = IPQSBT(_pqsbt);
        treasurySlhPk = _treasurySlhPk;
    }

    /// @notice Lock a Uniswap V3 LP NFT under dual post-quantum keys.
    /// @param tokenId Uniswap V3 NonfungiblePositionManager tokenId (must be approved for this contract).
    /// @param unlockTime 0 for permanent Burn & Earn, or a future unix timestamp for Term-Latch mode.
    /// @param slhPk 32-byte SLH-DSA-SHA2-128s cold root public key.
    /// @param mlDsaPkHash keccak256 of the 1952-byte ML-DSA-65 harvest public key.
    /// @param deadline Signature expiration timestamp.
    /// @param slhPopSig 7856-byte SLH-DSA proof-of-possession signature bound to msg.sender.
    function lock(
        uint256 tokenId,
        uint64 unlockTime,
        bytes32 slhPk,
        bytes32 mlDsaPkHash,
        uint64 deadline,
        bytes calldata slhPopSig
    ) external nonReentrant {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (slhPk == bytes32(0) || mlDsaPkHash == bytes32(0)) revert ZeroKey();
        if (_locks[tokenId].active) revert AlreadyLocked();
        if (unlockTime != 0 && unlockTime <= block.timestamp) revert InvalidUnlockTime();

        Lock storage lk = _locks[tokenId];
        {
            (,, address token0, address token1, uint24 poolFee,,, uint128 liquidity,,,,) =
                positionManager.positions(tokenId);
            if (liquidity == 0) revert ZeroLiquidity();
            lk.token0 = token0;
            lk.token1 = token1;
            lk.poolFee = poolFee;
        }

        uint64 nonce = nonces[tokenId]++;
        {
            bytes32 digest = lockDigest(msg.sender, tokenId, unlockTime, slhPk, mlDsaPkHash, nonce, deadline);
            _verifySlhDsa(slhPk, digest, slhPopSig);
        }
        {
            (bool hasPqsbt, bool eoaDisabled, uint16 feeBps) = getCreatorPqStatus(msg.sender);
            lk.feeBps = feeBps;
            lk.pqVerifiedAtLock = hasPqsbt || eoaDisabled;
        }

        lk.slhPk = slhPk;
        lk.mlDsaPkHash = mlDsaPkHash;
        lk.locker = msg.sender;
        lk.lockedAt = uint64(block.timestamp);
        lk.unlockTime = unlockTime;
        lk.active = true;

        _addActiveToken(tokenId);

        positionManager.transferFrom(msg.sender, address(this), tokenId);
        if (positionManager.ownerOf(tokenId) != address(this)) revert CustodyCheckFailed();

        emit PositionLocked(
            tokenId,
            msg.sender,
            slhPk,
            mlDsaPkHash,
            unlockTime,
            lk.feeBps,
            lk.pqVerifiedAtLock,
            lk.token0,
            lk.token1,
            lk.poolFee,
            nonce
        );
    }

    /// @notice Collect accrued Uniswap V3 trading fees for a locked LP NFT using an ML-DSA-65 signature.
    /// @dev Callable by any relayer or fresh EOA — zero ecrecover dependency.
    function harvest(
        uint256 tokenId,
        address recipient,
        uint128 amount0Max,
        uint128 amount1Max,
        uint64 deadline,
        bytes calldata mlDsaPk,
        bytes calldata mlDsaSig
    ) external nonReentrant returns (uint256 payout0, uint256 payout1) {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (recipient == address(0)) revert ZeroAddress();
        if (amount0Max == 0 && amount1Max == 0) revert ZeroHarvestBounds();

        Lock storage lk = _locks[tokenId];
        if (!lk.active) revert NotLocked();
        if (mlDsaPk.length != ML_DSA_PK_LEN) revert InvalidMlDsaKeyLength();
        if (keccak256(mlDsaPk) != lk.mlDsaPkHash) revert MlDsaKeyMismatch();

        uint64 nonce = nonces[tokenId]++;
        {
            bytes32 digest = harvestDigest(tokenId, recipient, amount0Max, amount1Max, nonce, deadline);
            _verifyMlDsa(mlDsaPk, mlDsaSig, digest);
        }

        (payout0, payout1) = _collectAndDistribute(tokenId, recipient, amount0Max, amount1Max, nonce);
    }

    function _collectAndDistribute(
        uint256 tokenId,
        address recipient,
        uint128 amount0Max,
        uint128 amount1Max,
        uint64 nonce
    ) internal returns (uint256 payout0, uint256 payout1) {
        Lock storage lk = _locks[tokenId];
        address token0 = lk.token0;
        address token1 = lk.token1;
        uint16 feeBps = lk.feeBps;

        uint256 bal0Before = _balanceOf(token0);
        uint256 bal1Before = _balanceOf(token1);

        positionManager.collect(
            INonfungiblePositionManager.CollectParams({
                tokenId: tokenId,
                recipient: address(this),
                amount0Max: amount0Max,
                amount1Max: amount1Max
            })
        );

        uint256 received0 = _balanceOf(token0) - bal0Before;
        uint256 received1 = _balanceOf(token1) - bal1Before;
        if (received0 == 0 && received1 == 0) revert NothingToHarvest();

        // Strict CEI: accrue both protocol fee balances BEFORE making any external token transfers.
        uint256 cut0 = (received0 * feeBps) / BPS_DENOMINATOR;
        uint256 cut1 = (received1 * feeBps) / BPS_DENOMINATOR;
        payout0 = received0 - cut0;
        payout1 = received1 - cut1;

        if (cut0 > 0) protocolFees[token0] += cut0;
        if (cut1 > 0) protocolFees[token1] += cut1;

        if (payout0 > 0) _safeTransfer(token0, recipient, payout0);
        if (payout1 > 0) _safeTransfer(token1, recipient, payout1);

        emit FeesHarvested(tokenId, recipient, token0, payout0, cut0, token1, payout1, cut1, nonce);
    }

    /// @notice Rotate the ML-DSA-65 harvest key hash using the SLH-DSA-SHA2-128s cold root key.
    function rotateHarvestKey(
        uint256 tokenId,
        bytes32 newMlDsaPkHash,
        uint64 deadline,
        bytes calldata slhSig
    ) external nonReentrant {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (newMlDsaPkHash == bytes32(0)) revert ZeroKey();

        Lock storage lk = _locks[tokenId];
        if (!lk.active) revert NotLocked();

        uint64 nonce = nonces[tokenId]++;
        bytes32 digest = rotateDigest(tokenId, newMlDsaPkHash, nonce, deadline);
        _verifySlhDsa(lk.slhPk, digest, slhSig);

        bytes32 oldHash = lk.mlDsaPkHash;
        lk.mlDsaPkHash = newMlDsaPkHash;

        emit HarvestKeyRotated(tokenId, oldHash, newMlDsaPkHash, nonce);
    }

    /// @notice Extend the unlock timestamp of a Term-Latch position using the SLH-DSA-SHA2-128s cold key.
    function extendLock(
        uint256 tokenId,
        uint64 newUnlockTime,
        uint64 deadline,
        bytes calldata slhSig
    ) external nonReentrant {
        if (block.timestamp > deadline) revert SignatureExpired();

        Lock storage lk = _locks[tokenId];
        if (!lk.active) revert NotLocked();
        if (lk.unlockTime == 0) revert PermanentLock();
        if (newUnlockTime <= lk.unlockTime || newUnlockTime <= block.timestamp) revert InvalidUnlockTime();

        uint64 nonce = nonces[tokenId]++;
        bytes32 digest = extendDigest(tokenId, newUnlockTime, nonce, deadline);
        _verifySlhDsa(lk.slhPk, digest, slhSig);

        uint64 oldUnlockTime = lk.unlockTime;
        lk.unlockTime = newUnlockTime;

        emit LockExtended(tokenId, oldUnlockTime, newUnlockTime, nonce);
    }

    /// @notice Irreversibly convert a Term-Latch position into a permanent Burn & Earn position.
    function burnForever(uint256 tokenId, uint64 deadline, bytes calldata slhSig) external nonReentrant {
        if (block.timestamp > deadline) revert SignatureExpired();

        Lock storage lk = _locks[tokenId];
        if (!lk.active) revert NotLocked();
        if (lk.unlockTime == 0) revert PermanentLock();

        uint64 nonce = nonces[tokenId]++;
        bytes32 digest = burnForeverDigest(tokenId, nonce, deadline);
        _verifySlhDsa(lk.slhPk, digest, slhSig);

        uint64 previousUnlockTime = lk.unlockTime;
        lk.unlockTime = 0;

        emit PositionBurnedForever(tokenId, previousUnlockTime, nonce);
    }

    /// @notice Withdraw a Term-Latch LP NFT after unlockTime expires, authorized solely by SLH-DSA-SHA2-128s.
    /// @dev Permanent Burn & Earn locks (unlockTime == 0) can never be withdrawn. Uncollected fees remain on the NFT.
    function withdraw(uint256 tokenId, address recipient, uint64 deadline, bytes calldata slhSig)
        external
        nonReentrant
    {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (recipient == address(0)) revert ZeroAddress();

        Lock storage lk = _locks[tokenId];
        if (!lk.active) revert NotLocked();
        if (lk.unlockTime == 0) revert PermanentLock();
        if (block.timestamp < lk.unlockTime) revert LockNotExpired();

        uint64 nonce = nonces[tokenId]++;
        bytes32 digest = withdrawDigest(tokenId, recipient, nonce, deadline);
        _verifySlhDsa(lk.slhPk, digest, slhSig);

        delete _locks[tokenId];
        _removeActiveToken(tokenId);

        positionManager.transferFrom(address(this), recipient, tokenId);

        emit PositionWithdrawn(tokenId, recipient, nonce);
    }

    /// @notice Sweep accrued protocol fees for a single token using the immutable SLH-DSA treasury root key.
    function sweepProtocolFees(address token, address recipient, uint64 deadline, bytes calldata slhSig)
        external
        nonReentrant
    {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (token == address(0) || recipient == address(0)) revert ZeroAddress();

        uint256 accrued = protocolFees[token];
        if (accrued == 0) revert NothingToHarvest();

        uint256 bal = _balanceOf(token);
        uint256 amount = accrued > bal ? bal : accrued;
        if (amount == 0) revert NothingToHarvest();

        uint64 nonce = treasuryNonce++;
        bytes32 digest = treasurySweepDigest(token, recipient, amount, nonce, deadline);
        _verifySlhDsa(treasurySlhPk, digest, slhSig);

        protocolFees[token] = 0;
        _safeTransfer(token, recipient, amount);

        emit ProtocolFeesSwept(token, recipient, amount, nonce);
    }

    // -------------------------------------------------------------------------
    // Views & Digest Builders
    // -------------------------------------------------------------------------

    function activeLockCount() external view returns (uint256) {
        return _activeTokenIds.length;
    }

    function getLock(uint256 tokenId) external view returns (Lock memory) {
        return _locks[tokenId];
    }

    function getActiveTokenIds(uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory ids, uint256 total)
    {
        total = _activeTokenIds.length;
        if (offset >= total || limit == 0) {
            return (new uint256[](0), total);
        }
        uint256 end = offset + limit;
        if (end > total) end = total;
        uint256 count = end - offset;
        ids = new uint256[](count);
        for (uint256 i = 0; i < count; ++i) {
            ids[i] = _activeTokenIds[offset + i];
        }
    }

    function getCreatorPqStatus(address account)
        public
        view
        returns (bool hasPqsbt, bool eoaSignDisabled, uint16 applicableFeeBps)
    {
        if (address(pqsbt) != address(0)) {
            try pqsbt.balanceOf(account) returns (uint256 bal) {
                hasPqsbt = bal > 0;
            } catch {}
        }
        if (address(eoaPolicy) != address(0)) {
            try eoaPolicy.isEoaSignDisabled(account) returns (bool disabled) {
                eoaSignDisabled = disabled;
            } catch {}
        }
        applicableFeeBps = (hasPqsbt || eoaSignDisabled) ? PQ_VERIFIED_FEE_BPS : STANDARD_FEE_BPS;
    }

    function lockDigest(
        address locker,
        uint256 tokenId,
        uint64 unlockTime,
        bytes32 slhPk,
        bytes32 mlDsaPkHash,
        uint64 nonce,
        uint64 deadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                DOMAIN_LOCK_POP,
                block.chainid,
                address(this),
                locker,
                tokenId,
                unlockTime,
                slhPk,
                mlDsaPkHash,
                nonce,
                deadline
            )
        );
    }

    function harvestDigest(
        uint256 tokenId,
        address recipient,
        uint128 amount0Max,
        uint128 amount1Max,
        uint64 nonce,
        uint64 deadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                DOMAIN_HARVEST, block.chainid, address(this), tokenId, recipient, amount0Max, amount1Max, nonce, deadline
            )
        );
    }

    function rotateDigest(uint256 tokenId, bytes32 newMlDsaPkHash, uint64 nonce, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(DOMAIN_ROTATE_HARVEST, block.chainid, address(this), tokenId, newMlDsaPkHash, nonce, deadline)
        );
    }

    function extendDigest(uint256 tokenId, uint64 newUnlockTime, uint64 nonce, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(DOMAIN_EXTEND_LOCK, block.chainid, address(this), tokenId, newUnlockTime, nonce, deadline)
        );
    }

    function burnForeverDigest(uint256 tokenId, uint64 nonce, uint64 deadline) public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_BURN_FOREVER, block.chainid, address(this), tokenId, nonce, deadline));
    }

    function withdrawDigest(uint256 tokenId, address recipient, uint64 nonce, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(DOMAIN_WITHDRAW, block.chainid, address(this), tokenId, recipient, nonce, deadline));
    }

    function treasurySweepDigest(address token, address recipient, uint256 amount, uint64 nonce, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(DOMAIN_TREASURY_SWEEP, block.chainid, address(this), token, recipient, amount, nonce, deadline)
        );
    }

    // -------------------------------------------------------------------------
    // Internal Helpers (Zero ecrecover)
    // -------------------------------------------------------------------------

    function _addActiveToken(uint256 tokenId) internal {
        if (_activeIndexPlusOne[tokenId] == 0) {
            _activeTokenIds.push(tokenId);
            _activeIndexPlusOne[tokenId] = _activeTokenIds.length;
        }
    }

    function _removeActiveToken(uint256 tokenId) internal {
        uint256 idxPlusOne = _activeIndexPlusOne[tokenId];
        if (idxPlusOne == 0) return;
        uint256 idx = idxPlusOne - 1;
        uint256 lastIdx = _activeTokenIds.length - 1;
        if (idx != lastIdx) {
            uint256 movedId = _activeTokenIds[lastIdx];
            _activeTokenIds[idx] = movedId;
            _activeIndexPlusOne[movedId] = idx + 1;
        }
        _activeTokenIds.pop();
        delete _activeIndexPlusOne[tokenId];
    }

    function _verifyMlDsa(bytes calldata pk, bytes calldata sig, bytes32 digest) internal view {
        if (sig.length != ML_DSA_SIG_LEN) revert InvalidMlDsaSigLength();
        bytes memory input = bytes.concat(pk, sig, digest);
        (bool ok, bytes memory ret) = ML_DSA_PRECOMPILE.staticcall(input);
        if (!ok || ret.length != 32 || abi.decode(ret, (uint256)) != 1) {
            revert InvalidPostQuantumSignature();
        }
    }

    function _verifySlhDsa(bytes32 pk, bytes32 digest, bytes calldata sig) internal view {
        if (sig.length != SLH_DSA_SIG_LEN) revert InvalidSlhDsaSigLength();
        bytes memory input = bytes.concat(pk, digest, sig);
        (bool ok, bytes memory ret) = SLH_DSA_PRECOMPILE.staticcall(input);
        if (!ok || ret.length != 32 || abi.decode(ret, (uint256)) != 1) {
            revert InvalidPostQuantumSignature();
        }
    }

    function _balanceOf(address token) internal view returns (uint256) {
        return IERC20Minimal(token).balanceOf(address(this));
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) {
            revert TransferFailed();
        }
    }
}
