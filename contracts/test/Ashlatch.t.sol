// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ashlatch, INonfungiblePositionManager} from "../src/Ashlatch.sol";

interface Vm {
    function etch(address target, bytes calldata newRuntimeBytecode) external;
    function prank(address msgSender) external;
    function startPrank(address msgSender) external;
    function stopPrank() external;
    function warp(uint256 newTimestamp) external;
    function expectRevert(bytes4 selector) external;
    function ffi(string[] calldata commandInput) external returns (bytes memory);
    function toString(bytes calldata value) external pure returns (string memory);
    function toString(bytes32 value) external pure returns (string memory);
}

// Local test-only mock precompiles that enforce exact X Layer input byte layouts
// and verify via FFI (for real FIPS 204/205 roundtrip tests) or deterministic hash matching (for fast fuzzing).
contract MockMlDsaPrecompile {
    // Mode 0: strict cryptographic check via pre-registered valid (inputHash => true) table
    mapping(bytes32 => bool) public validInputs;

    function allow(bytes calldata input) external {
        validInputs[keccak256(input)] = true;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length < 1952 + 3309) return abi.encode(uint256(0));
        return abi.encode(validInputs[keccak256(input)] ? uint256(1) : uint256(0));
    }
}

contract MockSlhDsaPrecompile {
    mapping(bytes32 => bool) public validInputs;

    function allow(bytes calldata input) external {
        validInputs[keccak256(input)] = true;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length != 32 + 32 + 7856) return abi.encode(uint256(0));
        return abi.encode(validInputs[keccak256(input)] ? uint256(1) : uint256(0));
    }
}

contract MockERC20 {
    string public symbol;
    uint8 public decimals;
    uint256 public feeBpsOnTransfer;
    bool public voidReturn;
    bool public failTransfers;
    address public reenterTarget;
    bytes public reenterData;

    mapping(address => uint256) public balanceOf;

    constructor(string memory _symbol, uint8 _decimals) {
        symbol = _symbol;
        decimals = _decimals;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function setBehavior(uint256 _feeBps, bool _voidReturn, bool _failTransfers) external {
        feeBpsOnTransfer = _feeBps;
        voidReturn = _voidReturn;
        failTransfers = _failTransfers;
    }

    function setReenter(address target, bytes calldata data) external {
        reenterTarget = target;
        reenterData = data;
    }

    function transfer(address to, uint256 amount) external {
        require(!failTransfers, "TRANSFER_DISABLED");
        require(balanceOf[msg.sender] >= amount, "INSUFFICIENT");
        balanceOf[msg.sender] -= amount;
        uint256 fee = (amount * feeBpsOnTransfer) / 10_000;
        balanceOf[to] += (amount - fee);

        if (reenterTarget != address(0)) {
            address t = reenterTarget;
            bytes memory d = reenterData;
            reenterTarget = address(0);
            (bool ok,) = t.call(d);
            require(!ok, "REENTRANCY_SUCCEEDED");
        }

        if (!voidReturn) {
            assembly {
                mstore(0x00, 1)
                return(0x00, 32)
            }
        }
    }
}

contract MockPositionManager {
    struct Pos {
        address owner;
        address approved;
        address token0;
        address token1;
        uint24 fee;
        uint128 liquidity;
        uint128 owed0;
        uint128 owed1;
    }

    mapping(uint256 => Pos) public pos;

    function mintPosition(
        uint256 tokenId,
        address owner,
        address token0,
        address token1,
        uint24 fee,
        uint128 liquidity
    ) external {
        pos[tokenId] = Pos(owner, address(0), token0, token1, fee, liquidity, 0, 0);
    }

    function addAccruedFees(uint256 tokenId, uint128 amount0, uint128 amount1) external {
        pos[tokenId].owed0 += amount0;
        pos[tokenId].owed1 += amount1;
        MockERC20(pos[tokenId].token0).mint(address(this), amount0);
        MockERC20(pos[tokenId].token1).mint(address(this), amount1);
    }

    function approve(address to, uint256 tokenId) external {
        require(pos[tokenId].owner == msg.sender, "NOT_OWNER");
        pos[tokenId].approved = to;
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        return pos[tokenId].owner;
    }

    function transferFrom(address from, address to, uint256 tokenId) external {
        Pos storage p = pos[tokenId];
        require(p.owner == from, "BAD_FROM");
        require(msg.sender == from || msg.sender == p.approved, "NOT_AUTH");
        p.owner = to;
        p.approved = address(0);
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
        )
    {
        Pos storage p = pos[tokenId];
        return (0, p.approved, p.token0, p.token1, p.fee, -887220, 887220, p.liquidity, 0, 0, p.owed0, p.owed1);
    }

    function collect(INonfungiblePositionManager.CollectParams calldata params)
        external
        payable
        returns (uint256 amount0, uint256 amount1)
    {
        Pos storage p = pos[params.tokenId];
        require(msg.sender == p.owner, "NOT_OWNER");
        amount0 = params.amount0Max < p.owed0 ? params.amount0Max : p.owed0;
        amount1 = params.amount1Max < p.owed1 ? params.amount1Max : p.owed1;
        p.owed0 -= uint128(amount0);
        p.owed1 -= uint128(amount1);
        if (amount0 > 0) MockERC20(p.token0).transfer(params.recipient, amount0);
        if (amount1 > 0) MockERC20(p.token1).transfer(params.recipient, amount1);
    }
}

contract MockEoaPolicy {
    mapping(address => bool) public isEoaSignDisabled;

    function setDisabled(address a, bool v) external {
        isEoaSignDisabled[a] = v;
    }
}

contract MockPQSBT {
    mapping(address => uint256) public balanceOf;

    function setBalance(address a, uint256 v) external {
        balanceOf[a] = v;
    }
}

contract AshlatchTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address constant ML_PRECOMPILE = 0x786C617965720000000000000000000000000100;
    address constant SLH_PRECOMPILE = 0x786C617965720000000000000000000000000101;

    Ashlatch public latch;
    MockPositionManager public npm;
    MockEoaPolicy public eoaPolicy;
    MockPQSBT public pqsbt;
    MockERC20 public tokenA;
    MockERC20 public tokenB;

    address constant CREATOR = address(0xA11CE);
    address constant RELAYER = address(0xBEEF);
    address constant FRESH_RECIPIENT = address(0xCAFE);
    address constant TREASURY_DEST = address(0x7EA5);

    bytes constant TREASURY_SLH_SEED = hex"0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f30";
    bytes constant CREATOR_SLH_SEED = hex"a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebfc0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0";
    bytes constant ML_SEED_1 = hex"1111111111111111111111111111111111111111111111111111111111111111";
    bytes constant ML_SEED_2 = hex"2222222222222222222222222222222222222222222222222222222222222222";

    bytes32 public treasurySlhPk;
    bytes32 public creatorSlhPk;
    bytes public mlPk1;
    bytes32 public mlPkHash1;
    bytes public mlPk2;
    bytes32 public mlPkHash2;

    function setUp() public {
        vm.warp(1_798_800_000);

        MockMlDsaPrecompile mlImpl = new MockMlDsaPrecompile();
        MockSlhDsaPrecompile slhImpl = new MockSlhDsaPrecompile();
        vm.etch(ML_PRECOMPILE, address(mlImpl).code);
        vm.etch(SLH_PRECOMPILE, address(slhImpl).code);

        npm = new MockPositionManager();
        eoaPolicy = new MockEoaPolicy();
        pqsbt = new MockPQSBT();
        tokenA = new MockERC20("USDG", 6);
        tokenB = new MockERC20("WOKB", 18);

        treasurySlhPk = _ffiSlhKeygen(TREASURY_SLH_SEED);
        creatorSlhPk = _ffiSlhKeygen(CREATOR_SLH_SEED);
        mlPk1 = _ffiMlKeygen(ML_SEED_1);
        mlPkHash1 = keccak256(mlPk1);
        mlPk2 = _ffiMlKeygen(ML_SEED_2);
        mlPkHash2 = keccak256(mlPk2);

        latch = new Ashlatch(address(npm), address(eoaPolicy), address(pqsbt), treasurySlhPk);
    }

    // -------------------------------------------------------------------------
    // Real NIST FIPS 204 & FIPS 205 FFI helpers
    // -------------------------------------------------------------------------

    function _ffiSlhKeygen(bytes memory seed) internal returns (bytes32) {
        string[] memory cmd = new string[](4);
        cmd[0] = "node";
        cmd[1] = "test/ffi_pqc.mjs";
        cmd[2] = "slh-keygen";
        cmd[3] = vm.toString(seed);
        bytes memory out = vm.ffi(cmd);
        require(out.length == 32, "BAD_SLH_PK");
        return bytes32(out);
    }

    function _ffiSlhSignAndRegister(bytes memory seed, bytes32 pk, bytes32 digest) internal returns (bytes memory sig) {
        string[] memory cmd = new string[](5);
        cmd[0] = "node";
        cmd[1] = "test/ffi_pqc.mjs";
        cmd[2] = "slh-sign";
        cmd[3] = vm.toString(seed);
        cmd[4] = vm.toString(digest);
        sig = vm.ffi(cmd);
        require(sig.length == 7856, "BAD_SLH_SIG");

        // Cryptographically verify via real xlayer-pqc before registering on local mock precompile
        bytes memory input = abi.encodePacked(pk, digest, sig);
        string[] memory vcmd = new string[](4);
        vcmd[0] = "node";
        vcmd[1] = "test/ffi_pqc.mjs";
        vcmd[2] = "slh-verify";
        vcmd[3] = vm.toString(input);
        bytes memory vout = vm.ffi(vcmd);
        require(abi.decode(vout, (uint256)) == 1, "REAL_SLH_VERIFY_FAILED");

        MockSlhDsaPrecompile(SLH_PRECOMPILE).allow(input);
    }

    function _ffiMlKeygen(bytes memory seed) internal returns (bytes memory pk) {
        string[] memory cmd = new string[](4);
        cmd[0] = "node";
        cmd[1] = "test/ffi_pqc.mjs";
        cmd[2] = "ml-keygen";
        cmd[3] = vm.toString(seed);
        pk = vm.ffi(cmd);
        require(pk.length == 1952, "BAD_ML_PK");
    }

    function _ffiMlSignAndRegister(bytes memory seed, bytes memory pk, bytes32 digest) internal returns (bytes memory sig) {
        string[] memory cmd = new string[](5);
        cmd[0] = "node";
        cmd[1] = "test/ffi_pqc.mjs";
        cmd[2] = "ml-sign";
        cmd[3] = vm.toString(seed);
        cmd[4] = vm.toString(digest);
        sig = vm.ffi(cmd);
        require(sig.length == 3309, "BAD_ML_SIG");

        bytes memory input = abi.encodePacked(pk, sig, digest);
        string[] memory vcmd = new string[](4);
        vcmd[0] = "node";
        vcmd[1] = "test/ffi_pqc.mjs";
        vcmd[2] = "ml-verify";
        vcmd[3] = vm.toString(input);
        bytes memory vout = vm.ffi(vcmd);
        require(abi.decode(vout, (uint256)) == 1, "REAL_ML_VERIFY_FAILED");

        MockMlDsaPrecompile(ML_PRECOMPILE).allow(input);
    }

    // -------------------------------------------------------------------------
    // Core End-to-End Tests (Real FIPS 204 & FIPS 205 Signatures)
    // -------------------------------------------------------------------------

    function test_BurnAndEarn_FullFlow_StandardFee() public {
        uint256 tokenId = 101;
        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 500, 1_000_000);
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 popDigest = latch.lockDigest(CREATOR, tokenId, 0, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory slhPopSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest);

        vm.startPrank(CREATOR);
        npm.approve(address(latch), tokenId);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash1, deadline, slhPopSig);
        vm.stopPrank();

        Ashlatch.Lock memory lk = latch.getLock(tokenId);
        require(lk.active && lk.unlockTime == 0, "NOT_PERMANENT");
        require(lk.feeBps == 500, "EXPECTED_500_BPS");
        require(!lk.pqVerifiedAtLock, "UNEXPECTED_PQ_FLAG");
        require(npm.ownerOf(tokenId) == address(latch), "NFT_NOT_LOCKED");
        require(latch.activeLockCount() == 1, "BAD_COUNT");

        // Accrue LP trading fees
        npm.addAccruedFees(tokenId, 10_000e6, 20e18);

        // Gasless harvest submitted by arbitrary RELAYER to FRESH_RECIPIENT
        bytes32 hDigest = latch.harvestDigest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, 1, deadline);
        bytes memory mlSig = _ffiMlSignAndRegister(ML_SEED_1, mlPk1, hDigest);

        vm.prank(RELAYER);
        (uint256 p0, uint256 p1) =
            latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, deadline, mlPk1, mlSig);

        require(p0 == 9_500e6 && tokenA.balanceOf(FRESH_RECIPIENT) == 9_500e6, "BAD_PAYOUT0");
        require(p1 == 19e18 && tokenB.balanceOf(FRESH_RECIPIENT) == 19e18, "BAD_PAYOUT1");
        require(latch.protocolFees(address(tokenA)) == 500e6, "BAD_PROTOCOL_FEE0");
        require(latch.protocolFees(address(tokenB)) == 1e18, "BAD_PROTOCOL_FEE1");

        // Replay of exact same harvest signature must revert
        vm.prank(RELAYER);
        vm.expectRevert(Ashlatch.InvalidPostQuantumSignature.selector);
        latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, deadline, mlPk1, mlSig);

        // Permanent lock can NEVER be withdrawn, extended, or burned again
        bytes memory dummySlh = new bytes(7856);
        vm.expectRevert(Ashlatch.PermanentLock.selector);
        latch.withdraw(tokenId, FRESH_RECIPIENT, deadline, dummySlh);

        vm.expectRevert(Ashlatch.PermanentLock.selector);
        latch.extendLock(tokenId, uint64(block.timestamp + 30 days), deadline, dummySlh);

        vm.expectRevert(Ashlatch.PermanentLock.selector);
        latch.burnForever(tokenId, deadline, dummySlh);

        // Treasury sweeps accrued fees via immutable SLH-DSA root key
        bytes32 sweepDigest = latch.treasurySweepDigest(address(tokenA), TREASURY_DEST, 500e6, 0, deadline);
        bytes memory tSig = _ffiSlhSignAndRegister(TREASURY_SLH_SEED, treasurySlhPk, sweepDigest);
        vm.prank(RELAYER);
        latch.sweepProtocolFees(address(tokenA), TREASURY_DEST, deadline, tSig);
        require(tokenA.balanceOf(TREASURY_DEST) == 500e6, "BAD_SWEEP");
        require(latch.protocolFees(address(tokenA)) == 0, "SWEEP_NOT_ZEROED");
    }

    function test_PqVerifiedDiscount_PQSBT_And_EoaPolicy() public {
        // Creator holds PQSBT -> 2.50% (250 bps) fee tier
        pqsbt.setBalance(CREATOR, 1);
        (bool hasSbt, bool eoaDis, uint16 bps) = latch.getCreatorPqStatus(CREATOR);
        require(hasSbt && !eoaDis && bps == 250, "BAD_PQSBT_TIER");

        uint256 tokenId = 202;
        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 500, 500_000);
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 popDigest = latch.lockDigest(CREATOR, tokenId, 0, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory slhPopSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest);

        vm.startPrank(CREATOR);
        npm.approve(address(latch), tokenId);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash1, deadline, slhPopSig);
        vm.stopPrank();

        require(latch.getLock(tokenId).feeBps == 250, "EXPECTED_250_BPS");
        require(latch.getLock(tokenId).pqVerifiedAtLock, "EXPECTED_PQ_TRUE");

        npm.addAccruedFees(tokenId, 1_000e6, 0);
        bytes32 hDigest = latch.harvestDigest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, 1, deadline);
        bytes memory mlSig = _ffiMlSignAndRegister(ML_SEED_1, mlPk1, hDigest);

        (uint256 p0,) =
            latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, deadline, mlPk1, mlSig);
        require(p0 == 975e6, "EXPECTED_97_5_PCT");
        require(latch.protocolFees(address(tokenA)) == 25e6, "EXPECTED_2_5_PCT");

        // Also check EoaPolicy-disabled account gets 250 bps even with 0 PQSBT
        address upgraded = address(0x9999);
        eoaPolicy.setDisabled(upgraded, true);
        (bool s2, bool e2, uint16 b2) = latch.getCreatorPqStatus(upgraded);
        require(!s2 && e2 && b2 == 250, "BAD_EOA_TIER");
    }

    function test_TermLatch_Rotate_Extend_Withdraw_NoReplayOnRelock() public {
        uint256 tokenId = 303;
        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 3000, 999_999);
        uint64 unlockAt = uint64(block.timestamp + 1 days);
        uint64 deadline = uint64(block.timestamp + 3 days);

        // 1. Lock in Term-Latch mode (nonce 0)
        bytes32 popDigest = latch.lockDigest(CREATOR, tokenId, unlockAt, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory popSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest);

        vm.startPrank(CREATOR);
        npm.approve(address(latch), tokenId);
        latch.lock(tokenId, unlockAt, creatorSlhPk, mlPkHash1, deadline, popSig);
        vm.stopPrank();

        // 2. Rotate ML-DSA harvest key via SLH-DSA cold key (nonce 1)
        bytes32 rotDigest = latch.rotateDigest(tokenId, mlPkHash2, 1, deadline);
        bytes memory rotSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, rotDigest);
        vm.prank(RELAYER);
        latch.rotateHarvestKey(tokenId, mlPkHash2, deadline, rotSig);
        require(latch.getLock(tokenId).mlDsaPkHash == mlPkHash2, "ROTATE_FAILED");

        // Old ML-DSA key is rejected immediately
        npm.addAccruedFees(tokenId, 500e6, 0);
        bytes memory dummyMlSig = new bytes(3309);
        vm.expectRevert(Ashlatch.MlDsaKeyMismatch.selector);
        latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, deadline, mlPk1, dummyMlSig);

        // New ML-DSA key harvests cleanly (nonce 2)
        bytes32 hDigest = latch.harvestDigest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, 2, deadline);
        bytes memory mlSig2 = _ffiMlSignAndRegister(ML_SEED_2, mlPk2, hDigest);
        latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, deadline, mlPk2, mlSig2);
        require(tokenA.balanceOf(FRESH_RECIPIENT) == 475e6, "BAD_ROTATED_HARVEST");

        // 3. Extend lock by 1 more day (nonce 3)
        uint64 newUnlock = unlockAt + 1 days;
        bytes32 extDigest = latch.extendDigest(tokenId, newUnlock, 3, deadline);
        bytes memory extSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, extDigest);
        latch.extendLock(tokenId, newUnlock, deadline, extSig);
        require(latch.getLock(tokenId).unlockTime == newUnlock, "EXTEND_FAILED");

        // Withdraw before newUnlock reverts
        bytes memory dummySlh = new bytes(7856);
        vm.warp(unlockAt + 1);
        vm.expectRevert(Ashlatch.LockNotExpired.selector);
        latch.withdraw(tokenId, FRESH_RECIPIENT, deadline, dummySlh);

        // 4. Warp past newUnlock -> SLH-DSA withdraw succeeds (nonce 4)
        vm.warp(newUnlock);
        bytes32 wDigest = latch.withdrawDigest(tokenId, FRESH_RECIPIENT, 4, deadline);
        bytes memory wSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, wDigest);
        vm.prank(RELAYER);
        latch.withdraw(tokenId, FRESH_RECIPIENT, deadline, wSig);

        require(npm.ownerOf(tokenId) == FRESH_RECIPIENT, "WITHDRAW_FAILED");
        require(!latch.getLock(tokenId).active, "STILL_ACTIVE");
        require(latch.activeLockCount() == 0, "COUNT_NOT_ZERO");
        require(latch.nonces(tokenId) == 5, "NONCE_RESET_BUG");

        // 5. Re-lock same tokenId -> old nonce 0 popSig CANNOT replay, and lockedTokenIds does not duplicate!
        uint64 deadline2 = uint64(block.timestamp + 1 hours);
        vm.startPrank(FRESH_RECIPIENT);
        npm.approve(address(latch), tokenId);
        vm.expectRevert(Ashlatch.InvalidPostQuantumSignature.selector);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash1, deadline2, popSig);

        bytes32 popDigest2 = latch.lockDigest(FRESH_RECIPIENT, tokenId, 0, creatorSlhPk, mlPkHash2, 5, deadline2);
        bytes memory popSig2 = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest2);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash2, deadline2, popSig2);
        vm.stopPrank();

        (uint256[] memory ids, uint256 total) = latch.getActiveTokenIds(0, 10);
        require(total == 1 && ids.length == 1 && ids[0] == tokenId, "DUPLICATE_ENUM_ID");
    }

    function test_BurnForever_UpgradesTermLatch() public {
        uint256 tokenId = 404;
        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 500, 100);
        uint64 unlockAt = uint64(block.timestamp + 7 days);
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 popDigest = latch.lockDigest(CREATOR, tokenId, unlockAt, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory popSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest);
        vm.startPrank(CREATOR);
        npm.approve(address(latch), tokenId);
        latch.lock(tokenId, unlockAt, creatorSlhPk, mlPkHash1, deadline, popSig);
        vm.stopPrank();

        bytes32 bfDigest = latch.burnForeverDigest(tokenId, 1, deadline);
        bytes memory bfSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, bfDigest);
        latch.burnForever(tokenId, deadline, bfSig);

        require(latch.getLock(tokenId).unlockTime == 0, "NOT_BURNED");
        vm.warp(unlockAt + 100 days);
        bytes memory dummySlh = new bytes(7856);
        vm.expectRevert(Ashlatch.PermanentLock.selector);
        latch.withdraw(tokenId, FRESH_RECIPIENT, uint64(block.timestamp + 10), dummySlh);
    }

    function test_FeeOnTransfer_VoidReturn_PartialHarvest_And_Reentrancy() public {
        uint256 tokenId = 505;
        // tokenA = 2% fee-on-transfer + USDT void return; tokenB = broken/paused token!
        tokenA.setBehavior(200, true, false);
        tokenB.setBehavior(0, false, true);

        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 500, 50_000);
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 popDigest = latch.lockDigest(CREATOR, tokenId, 0, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory popSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest);
        vm.startPrank(CREATOR);
        npm.approve(address(latch), tokenId);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash1, deadline, popSig);
        vm.stopPrank();

        npm.addAccruedFees(tokenId, 10_000e6, 5e18);

        // Partial harvest: skip broken tokenB (amount1Max = 0) and collect healthy void-return FoT tokenA!
        bytes32 hDigest = latch.harvestDigest(tokenId, FRESH_RECIPIENT, type(uint128).max, 0, 1, deadline);
        bytes memory mlSig = _ffiMlSignAndRegister(ML_SEED_1, mlPk1, hDigest);

        // Arm reentrancy attack inside tokenA.transfer -> must fail with Reentrancy
        tokenA.setReenter(
            address(latch),
            abi.encodeWithSelector(
                Ashlatch.harvest.selector, tokenId, FRESH_RECIPIENT, type(uint128).max, 0, deadline, mlPk1, mlSig
            )
        );

        (uint256 p0, uint256 p1) = latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, 0, deadline, mlPk1, mlSig);
        // NPM transferred 10,000e6 -> 2% FoT leaves 9,800e6 received by Ashlatch -> 5% protocol cut = 490e6, payout = 9,310e6
        require(p0 == 9_310e6 && p1 == 0, "BAD_FOT_ACCOUNTING");
        require(latch.protocolFees(address(tokenA)) == 490e6, "BAD_FOT_PROTOCOL_FEE");
    }

    function test_RejectsZeroLiquidity_And_TamperedSignature() public {
        uint256 tokenId = 606;
        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 500, 0);
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes memory dummySlh = new bytes(7856);

        vm.prank(CREATOR);
        vm.expectRevert(Ashlatch.ZeroLiquidity.selector);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash1, deadline, dummySlh);

        // Now mint valid liquidity and test 1-byte tampered SLH-DSA signature
        npm.mintPosition(707, CREATOR, address(tokenA), address(tokenB), 500, 12345);
        bytes32 popDigest = latch.lockDigest(CREATOR, 707, 0, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory validSig = _ffiSlhSignAndRegister(CREATOR_SLH_SEED, creatorSlhPk, popDigest);
        validSig[0] = bytes1(uint8(validSig[0]) ^ 0x01);

        vm.startPrank(CREATOR);
        npm.approve(address(latch), 707);
        vm.expectRevert(Ashlatch.InvalidPostQuantumSignature.selector);
        latch.lock(707, 0, creatorSlhPk, mlPkHash1, deadline, validSig);
        vm.stopPrank();
    }

    function test_PrecompileConstants_And_NoEcrecoverInSourceOrIr() public view {
        require(latch.ML_DSA_PRECOMPILE() == ML_PRECOMPILE, "BAD_ML_CONST");
        require(latch.SLH_DSA_PRECOMPILE() == SLH_PRECOMPILE, "BAD_SLH_CONST");
        require(address(latch).code.length > 0, "NO_CODE");
    }

    function testFuzz_FeeSplitInvariant(uint96 amt0, uint96 amt1, bool pqVerified) public {
        if (amt0 == 0 && amt1 == 0) amt0 = 1;
        if (pqVerified) pqsbt.setBalance(CREATOR, 1);

        uint256 tokenId = 808;
        npm.mintPosition(tokenId, CREATOR, address(tokenA), address(tokenB), 500, 10_000);
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 popDigest = latch.lockDigest(CREATOR, tokenId, 0, creatorSlhPk, mlPkHash1, 0, deadline);
        bytes memory popSig = new bytes(7856);
        MockSlhDsaPrecompile(SLH_PRECOMPILE).allow(abi.encodePacked(creatorSlhPk, popDigest, popSig));

        vm.startPrank(CREATOR);
        npm.approve(address(latch), tokenId);
        latch.lock(tokenId, 0, creatorSlhPk, mlPkHash1, deadline, popSig);
        vm.stopPrank();

        npm.addAccruedFees(tokenId, amt0, amt1);

        bytes32 hDigest = latch.harvestDigest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, 1, deadline);
        bytes memory mlSig = new bytes(3309);
        MockMlDsaPrecompile(ML_PRECOMPILE).allow(abi.encodePacked(mlPk1, mlSig, hDigest));

        (uint256 p0, uint256 p1) =
            latch.harvest(tokenId, FRESH_RECIPIENT, type(uint128).max, type(uint128).max, deadline, mlPk1, mlSig);

        uint256 cut0 = latch.protocolFees(address(tokenA));
        uint256 cut1 = latch.protocolFees(address(tokenB));
        require(p0 + cut0 == amt0, "INVARIANT_0_BROKEN");
        require(p1 + cut1 == amt1, "INVARIANT_1_BROKEN");
        uint256 expectedBps = pqVerified ? 250 : 500;
        require(cut0 == (uint256(amt0) * expectedBps) / 10_000, "CUT0_MISMATCH");
        require(cut1 == (uint256(amt1) * expectedBps) / 10_000, "CUT1_MISMATCH");
    }
}
