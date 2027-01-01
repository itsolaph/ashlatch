import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { createWalletClient, custom, isAddress, type Address, type Hex } from 'viem';
import {
  ASHLATCH_ABI,
  ASHLATCH_ADDRESS,
  NPM_ABI,
  XLAYER_CHAIN_ID,
  XLAYER_CONTRACTS,
  XLAYER_EXPLORER,
} from '../lib/constants';
import {
  generateFreshMlDsaKey,
  generateKeyBundle,
  signMlDsaDigest,
  signSlhDsaDigest,
  type AshlatchKeyBundle,
} from '../lib/pqc';
import {
  fetchActiveLockedPositions,
  formatTokenUnits,
  inspectPosition,
  inspectWalletPqStatus,
  publicClient,
  shortHex,
  xlayerChain,
  type InspectedPosition,
  type WalletPqStatus,
} from '../lib/xlayer';

type TabKey = 'verify' | 'lock' | 'harvest';

interface Props {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  account: Address | null;
  onConnectWallet: () => Promise<Address | null>;
  contractDeployed: boolean;
  v3TotalSupply: bigint | null;
}

const MAX_U128 = (1n << 128n) - 1n;

function getEthereumProvider() {
  const w = window as unknown as { okxwallet?: unknown; ethereum?: unknown };
  return (w.okxwallet || w.ethereum) as Parameters<typeof custom>[0] | undefined;
}

async function ensureXLayerChain() {
  const provider = getEthereumProvider() as
    | { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }
    | undefined;
  if (!provider) throw new Error('No injected EVM wallet detected (install OKX Wallet or MetaMask).');
  const hexId = '0xc4';
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexId }] });
  } catch {
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: hexId,
          chainName: 'X Layer Mainnet',
          nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
          rpcUrls: ['https://rpc.xlayer.tech'],
          blockExplorerUrls: ['https://www.okx.com/web3/explorer/xlayer'],
        },
      ],
    });
  }
}

export function Workspace({ activeTab, onTabChange, account, onConnectWallet, contractDeployed, v3TotalSupply }: Props) {
  // Tab 1: Verify & Inspect state
  const [activeLocks, setActiveLocks] = useState<InspectedPosition[]>([]);
  const [loadingRegistry, setLoadingRegistry] = useState(false);
  const [tokenIdInput, setTokenIdInput] = useState('1');
  const [inspected, setInspected] = useState<InspectedPosition | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [pqAddrInput, setPqAddrInput] = useState('');
  const [pqStatus, setPqStatus] = useState<WalletPqStatus | null>(null);
  const [pqLoading, setPqLoading] = useState(false);

  // Tab 2: Lock LP NFT state
  const [lockTokenId, setLockTokenId] = useState('');
  const [lockMode, setLockMode] = useState<'burn' | 'term'>('burn');
  const [termDays, setTermDays] = useState('30');
  const [keyBundle, setKeyBundle] = useState<AshlatchKeyBundle | null>(null);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [lockStatus, setLockStatus] = useState<string | null>(null);
  const [lockTxHash, setLockTxHash] = useState<string | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);

  // Tab 3: Harvest & Key Ops state
  const [loadedBundle, setLoadedBundle] = useState<AshlatchKeyBundle | null>(null);
  const [opsTokenId, setOpsTokenId] = useState('');
  const [opsAction, setOpsAction] = useState<'harvest' | 'rotate' | 'extend' | 'burnForever' | 'withdraw'>('harvest');
  const [recipientInput, setRecipientInput] = useState('');
  const [collectToken0, setCollectToken0] = useState(true);
  const [collectToken1, setCollectToken1] = useState(true);
  const [extendDays, setExtendDays] = useState('30');
  const [submitMode, setSubmitMode] = useState<'relayer' | 'wallet'>('relayer');
  const [opsBusy, setOpsBusy] = useState(false);
  const [opsStatus, setOpsStatus] = useState<string | null>(null);
  const [opsTxHash, setOpsTxHash] = useState<string | null>(null);
  const [opsError, setOpsError] = useState<string | null>(null);

  // Sync URL ?tokenId= param on first mount + load active registry
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qId = params.get('tokenId');
    if (qId && /^\d+$/.test(qId)) {
      setTokenIdInput(qId);
      handleInspect(qId);
    } else {
      handleInspect('1');
    }

    if (contractDeployed) {
      setLoadingRegistry(true);
      fetchActiveLockedPositions(20)
        .then((rows) => {
          setActiveLocks(rows);
          if (!qId && rows.length > 0) {
            setTokenIdInput(rows[0].tokenId.toString());
            setInspected(rows[0]);
          }
        })
        .catch(() => {})
        .finally(() => setLoadingRegistry(false));
    }
  }, [contractDeployed]);

  useEffect(() => {
    if (account && !pqAddrInput) {
      setPqAddrInput(account);
      handleCheckPqAddress(account);
    }
    if (account && !recipientInput) {
      setRecipientInput(account);
    }
  }, [account]);

  async function handleInspect(rawId?: string) {
    const target = (rawId ?? tokenIdInput).trim();
    if (!/^\d+$/.test(target)) {
      setInspectError('Enter a valid numeric Uniswap V3 tokenId.');
      return;
    }
    setInspectLoading(true);
    setInspectError(null);
    try {
      const data = await inspectPosition(BigInt(target), contractDeployed);
      setInspected(data);
    } catch (err) {
      setInspected(null);
      setInspectError(err instanceof Error ? err.message : 'Position lookup failed.');
    } finally {
      setInspectLoading(false);
    }
  }

  async function handleCheckPqAddress(rawAddr?: string) {
    const addr = (rawAddr ?? pqAddrInput).trim();
    if (!isAddress(addr)) return;
    setPqLoading(true);
    try {
      const status = await inspectWalletPqStatus(addr as Address);
      setPqStatus(status);
    } finally {
      setPqLoading(false);
    }
  }

  function handleGenerateBundle() {
    const bundle = generateKeyBundle();
    setKeyBundle(bundle);
    setBackupDownloaded(false);
    setLockError(null);
  }

  function downloadBundle(bundle: AshlatchKeyBundle, suffix = '') {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ashlatch-keys-${bundle.slhDsa.publicKeyHex.slice(2, 10)}${suffix}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupDownloaded(true);
  }

  async function handleLockPosition() {
    setLockError(null);
    setLockTxHash(null);
    if (!contractDeployed) {
      setLockError('Ashlatch contract is pending mainnet broadcast. Dry-run address is ready; broadcast first.');
      return;
    }
    if (!/^\d+$/.test(lockTokenId.trim())) {
      setLockError('Enter a valid numeric Uniswap V3 tokenId you own.');
      return;
    }
    if (!keyBundle || !backupDownloaded) {
      setLockError('Generate and download your PQ keybundle backup before sealing.');
      return;
    }

    setLockBusy(true);
    try {
      const sender = account || (await onConnectWallet());
      if (!sender) throw new Error('Connect an EVM wallet first.');
      await ensureXLayerChain();
      const provider = getEthereumProvider();
      if (!provider) throw new Error('Wallet provider unavailable.');

      const walletClient = createWalletClient({
        account: sender,
        chain: xlayerChain,
        transport: custom(provider),
      });

      const tid = BigInt(lockTokenId.trim());
      setLockStatus('Checking Uniswap V3 NFT ownership & approval…');
      const [owner, approved, nonce] = await Promise.all([
        publicClient.readContract({ address: XLAYER_CONTRACTS.positionManager, abi: NPM_ABI, functionName: 'ownerOf', args: [tid] }),
        publicClient.readContract({ address: XLAYER_CONTRACTS.positionManager, abi: NPM_ABI, functionName: 'getApproved', args: [tid] }),
        publicClient.readContract({ address: ASHLATCH_ADDRESS, abi: ASHLATCH_ABI, functionName: 'nonces', args: [tid] }),
      ]);

      if (owner.toLowerCase() !== sender.toLowerCase()) {
        throw new Error(`Connected wallet does not own tokenId #${tid.toString()}.`);
      }

      if (approved.toLowerCase() !== ASHLATCH_ADDRESS.toLowerCase()) {
        setLockStatus('Requesting NFT approval for Ashlatch…');
        const approveTx = await walletClient.writeContract({
          address: XLAYER_CONTRACTS.positionManager,
          abi: NPM_ABI,
          functionName: 'approve',
          args: [ASHLATCH_ADDRESS, tid],
        });
        const approveReceipt = await publicClient.waitForTransactionReceipt({ hash: approveTx });
        if (approveReceipt.status !== 'success') {
          throw new Error('LP NFT approval transaction reverted on-chain.');
        }
      }

      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      const unlockTime = lockMode === 'burn' ? 0n : nowSec + BigInt(Math.max(1, Number(termDays) || 30)) * 86400n;
      const deadline = nowSec + 3600n;

      setLockStatus('Computing on-chain lockDigest & signing SLH-DSA-128s Proof-of-Possession…');
      const digest = await publicClient.readContract({
        address: ASHLATCH_ADDRESS,
        abi: ASHLATCH_ABI,
        functionName: 'lockDigest',
        args: [sender, tid, unlockTime, keyBundle.slhDsa.publicKeyHex, keyBundle.mlDsa.publicKeyHash, nonce, deadline],
      });

      const slhPopSig = signSlhDsaDigest(keyBundle.slhDsa.seedHex, digest);

      setLockStatus('Broadcasting Ashlatch.lock() with 7,856-byte SLH-DSA PoP…');
      const txHash = await walletClient.writeContract({
        address: ASHLATCH_ADDRESS,
        abi: ASHLATCH_ABI,
        functionName: 'lock',
        args: [tid, unlockTime, keyBundle.slhDsa.publicKeyHex, keyBundle.mlDsa.publicKeyHash, deadline, slhPopSig],
      });
      const lockReceipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      if (lockReceipt.status !== 'success') {
        throw new Error(`Lock transaction reverted on-chain (${txHash}).`);
      }
      setLockTxHash(txHash);
      setLockStatus('Position sealed on X Layer mainnet.');
      setLoadedBundle(keyBundle);
      setOpsTokenId(tid.toString());
    } catch (err) {
      setLockError(err instanceof Error ? err.message : 'Lock failed.');
    } finally {
      setLockBusy(false);
    }
  }

  function handleUploadBundle(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AshlatchKeyBundle;
        if (parsed.version !== 'ashlatch-keys-v1' || !parsed.slhDsa?.seedHex || !parsed.mlDsa?.seedHex) {
          throw new Error('Invalid Ashlatch keybundle JSON.');
        }
        setLoadedBundle(parsed);
        setOpsError(null);
      } catch (err) {
        setOpsError(err instanceof Error ? err.message : 'Failed to parse keybundle JSON.');
      }
    };
    reader.readAsText(file);
  }

  async function handleExecuteKeyOp() {
    setOpsError(null);
    setOpsTxHash(null);
    if (!contractDeployed) {
      setOpsError('Ashlatch contract is pending mainnet broadcast.');
      return;
    }
    if (!loadedBundle) {
      setOpsError('Load your Ashlatch keybundle JSON first (stays in browser memory).');
      return;
    }
    if (!/^\d+$/.test(opsTokenId.trim())) {
      setOpsError('Enter the locked Uniswap V3 tokenId.');
      return;
    }

    setOpsBusy(true);
    try {
      const tid = BigInt(opsTokenId.trim());
      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      const deadline = nowSec + 3600n;
      const nonce = await publicClient.readContract({
        address: ASHLATCH_ADDRESS,
        abi: ASHLATCH_ABI,
        functionName: 'nonces',
        args: [tid],
      });

      let payload: Record<string, unknown> = {};
      let freshMlKey: AshlatchKeyBundle['mlDsa'] | null = null;

      if (opsAction === 'harvest') {
        if (!isAddress(recipientInput.trim())) throw new Error('Enter a valid destination EVM address.');
        if (!collectToken0 && !collectToken1) throw new Error('Enable at least token0 or token1 to harvest.');
        const a0 = collectToken0 ? MAX_U128 : 0n;
        const a1 = collectToken1 ? MAX_U128 : 0n;
        setOpsStatus('Signing harvestDigest with ML-DSA-65 (3,309 B)…');
        const digest = await publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'harvestDigest',
          args: [tid, recipientInput.trim() as Address, a0, a1, nonce, deadline],
        });
        const mlSig = signMlDsaDigest(loadedBundle.mlDsa.seedHex, digest);
        payload = {
          action: 'harvest',
          tokenId: tid.toString(),
          recipient: recipientInput.trim(),
          amount0Max: a0.toString(),
          amount1Max: a1.toString(),
          deadline: deadline.toString(),
          mlDsaPk: loadedBundle.mlDsa.publicKeyHex,
          mlDsaSig: mlSig,
        };
      } else if (opsAction === 'rotate') {
        freshMlKey = generateFreshMlDsaKey();
        setOpsStatus('Signing rotateDigest with SLH-DSA-128s cold root (7,856 B)…');
        const digest = await publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'rotateDigest',
          args: [tid, freshMlKey.publicKeyHash, nonce, deadline],
        });
        const slhSig = signSlhDsaDigest(loadedBundle.slhDsa.seedHex, digest);
        payload = {
          action: 'rotateHarvestKey',
          tokenId: tid.toString(),
          newMlDsaPkHash: freshMlKey.publicKeyHash,
          deadline: deadline.toString(),
          slhSig,
        };
      } else if (opsAction === 'extend') {
        const lk = await publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'getLock',
          args: [tid],
        });
        const base = lk.unlockTime > nowSec ? lk.unlockTime : nowSec;
        const newUnlock = base + BigInt(Math.max(1, Number(extendDays) || 30)) * 86400n;
        setOpsStatus('Signing extendDigest with SLH-DSA-128s cold root…');
        const digest = await publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'extendDigest',
          args: [tid, newUnlock, nonce, deadline],
        });
        const slhSig = signSlhDsaDigest(loadedBundle.slhDsa.seedHex, digest);
        payload = {
          action: 'extendLock',
          tokenId: tid.toString(),
          newUnlockTime: newUnlock.toString(),
          deadline: deadline.toString(),
          slhSig,
        };
      } else if (opsAction === 'burnForever') {
        setOpsStatus('Signing burnForeverDigest with SLH-DSA-128s cold root…');
        const digest = await publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'burnForeverDigest',
          args: [tid, nonce, deadline],
        });
        const slhSig = signSlhDsaDigest(loadedBundle.slhDsa.seedHex, digest);
        payload = {
          action: 'burnForever',
          tokenId: tid.toString(),
          deadline: deadline.toString(),
          slhSig,
        };
      } else if (opsAction === 'withdraw') {
        if (!isAddress(recipientInput.trim())) throw new Error('Enter a valid destination EVM address.');
        setOpsStatus('Signing withdrawDigest with SLH-DSA-128s cold root…');
        const digest = await publicClient.readContract({
          address: ASHLATCH_ADDRESS,
          abi: ASHLATCH_ABI,
          functionName: 'withdrawDigest',
          args: [tid, recipientInput.trim() as Address, nonce, deadline],
        });
        const slhSig = signSlhDsaDigest(loadedBundle.slhDsa.seedHex, digest);
        payload = {
          action: 'withdraw',
          tokenId: tid.toString(),
          recipient: recipientInput.trim(),
          deadline: deadline.toString(),
          slhSig,
        };
      }

      if (submitMode === 'relayer') {
        setOpsStatus('Submitting post-quantum signed payload to gasless relayer…');
        const r = await fetch('/api/relay', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await r.json();
        if (!r.ok || !json.txHash || json.status !== 'success') {
          throw new Error(json.error || 'Relayed transaction reverted or failed on-chain.');
        }
        setOpsTxHash(json.txHash);
        setOpsStatus('Relayed and confirmed on X Layer mainnet.');
      } else {
        const sender = account || (await onConnectWallet());
        if (!sender) throw new Error('Connect a wallet to submit directly.');
        await ensureXLayerChain();
        const provider = getEthereumProvider();
        if (!provider) throw new Error('Wallet provider unavailable.');
        const walletClient = createWalletClient({
          account: sender,
          chain: xlayerChain,
          transport: custom(provider),
        });
        setOpsStatus('Submitting via connected wallet…');
        let txHash: Hex;
        if (opsAction === 'harvest') {
          txHash = await walletClient.writeContract({
            address: ASHLATCH_ADDRESS,
            abi: ASHLATCH_ABI,
            functionName: 'harvest',
            args: [
              tid,
              payload.recipient as Address,
              BigInt(payload.amount0Max as string),
              BigInt(payload.amount1Max as string),
              BigInt(payload.deadline as string),
              payload.mlDsaPk as Hex,
              payload.mlDsaSig as Hex,
            ],
          });
        } else if (opsAction === 'rotate') {
          txHash = await walletClient.writeContract({
            address: ASHLATCH_ADDRESS,
            abi: ASHLATCH_ABI,
            functionName: 'rotateHarvestKey',
            args: [tid, payload.newMlDsaPkHash as Hex, BigInt(payload.deadline as string), payload.slhSig as Hex],
          });
        } else if (opsAction === 'extend') {
          txHash = await walletClient.writeContract({
            address: ASHLATCH_ADDRESS,
            abi: ASHLATCH_ABI,
            functionName: 'extendLock',
            args: [tid, BigInt(payload.newUnlockTime as string), BigInt(payload.deadline as string), payload.slhSig as Hex],
          });
        } else if (opsAction === 'burnForever') {
          txHash = await walletClient.writeContract({
            address: ASHLATCH_ADDRESS,
            abi: ASHLATCH_ABI,
            functionName: 'burnForever',
            args: [tid, BigInt(payload.deadline as string), payload.slhSig as Hex],
          });
        } else {
          txHash = await walletClient.writeContract({
            address: ASHLATCH_ADDRESS,
            abi: ASHLATCH_ABI,
            functionName: 'withdraw',
            args: [tid, payload.recipient as Address, BigInt(payload.deadline as string), payload.slhSig as Hex],
          });
        }
        const opReceipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
        if (opReceipt.status !== 'success') {
          throw new Error(`Transaction reverted on-chain (${txHash}).`);
        }
        setOpsTxHash(txHash);
        setOpsStatus('Confirmed on X Layer mainnet.');
      }

      if (freshMlKey) {
        const updated: AshlatchKeyBundle = { ...loadedBundle, mlDsa: freshMlKey };
        setLoadedBundle(updated);
        downloadBundle(updated, '-rotated');
      }
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setOpsBusy(false);
    }
  }

  return (
    <section id="workspace" className="mx-auto max-w-[1160px] px-6 py-20 sm:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="font-display text-[32px] font-medium leading-[1.15] tracking-[-0.025em] text-[#0F1115] sm:text-[40px]">
            Live on X Layer.{' '}
            <span className="text-[#6B7280]">Verify, seal, or harvest.</span>
          </h2>
          <p className="mt-2.5 text-[14px] text-[#5F6672]">
            All post-quantum key generation and signing runs locally in your browser via vendored{' '}
            <span className="font-mono-tech text-[12px] text-[#0F1115]">okx/xlayer-sdk</span>. Seeds never leave your
            device.
          </p>
        </div>

        {/* Clean single-line pill tab bar */}
        <div className="inline-flex shrink-0 self-start rounded-full border border-[rgba(15,23,42,0.08)] bg-white p-1 shadow-xs sm:self-auto">
          {(
            [
              ['verify', 'Verify'],
              ['lock', 'Lock LP'],
              ['harvest', 'Harvest'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onTabChange(key)}
              className={`cursor-pointer whitespace-nowrap rounded-full px-4 py-1.5 text-[13px] font-medium transition ${
                activeTab === key ? 'bg-[#0F1115] text-white' : 'text-[#5F6672] hover:text-[#0F1115]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main unified Weir card surface */}
      <div className="weir-card mt-8 p-5 sm:p-8">
        {!contractDeployed && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/70 px-4 py-2.5 text-[12px] text-amber-900">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                <strong className="font-medium">Dry-run verified</strong> · Reads &amp; precompiles live now; writes
                unlock at <span className="font-mono-tech">{shortHex(ASHLATCH_ADDRESS, 6, 4)}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(ASHLATCH_ADDRESS)}
              className="inline-flex cursor-pointer items-center gap-1 font-mono-tech text-[11px] font-medium text-amber-900 underline-offset-2 hover:underline"
            >
              <Copy className="h-3 w-3" />
              Copy addr
            </button>
          </div>
        )}

        {/* TAB 1: VERIFY & INSPECT */}
        {activeTab === 'verify' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="text-[13px] font-medium text-[#0F1115]">Inspect any X Layer Uniswap V3 LP NFT</div>
              <p className="mt-1 text-[13px] text-[#5F6672]">
                Reads live state from <span className="font-mono-tech text-[12px]">NonfungiblePositionManager</span> (
                {v3TotalSupply ? v3TotalSupply.toLocaleString() : '87,422+'} NFTs) and Ashlatch on{' '}
                <span className="whitespace-nowrap">X Layer (196).</span>
              </p>

              <form
                className="mt-4 flex gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleInspect();
                }}
              >
                <input
                  type="text"
                  value={tokenIdInput}
                  onChange={(e) => setTokenIdInput(e.target.value)}
                  placeholder="Enter Uniswap V3 tokenId (e.g. 1)"
                  className="weir-well flex-1 border border-transparent px-4 py-2.5 font-mono-tech text-[13px] text-[#0F1115] outline-none focus:border-[#2563EB] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={inspectLoading}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0F1115] px-5 py-2.5 text-[13px] font-medium text-white transition hover:bg-[#232730] disabled:opacity-60"
                >
                  {inspectLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  Inspect
                </button>
              </form>

              {inspectError && (
                <div className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{inspectError}</div>
              )}

              {inspected && (
                <div className="mt-5 rounded-2xl border border-[#ECEEF2] bg-[#FAFAFB] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEEF2] pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[18px] font-semibold text-[#0F1115] tabular">
                          {inspected.token0.symbol} / {inspected.token1.symbol}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 font-mono-tech text-[11px] text-[#5F6672] border border-[#E5E7EB]">
                          {(inspected.poolFee / 10000).toFixed(2)}%
                        </span>
                        <span className="font-mono-tech text-[12px] text-[#9CA3AF]">
                          #{inspected.tokenId.toString()}
                        </span>
                      </div>
                      <div className="mt-1 font-mono-tech text-[11px] text-[#6B7280]">
                        Owner: {shortHex(inspected.owner, 8, 6)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {inspected.isLockedInAshlatch && inspected.lock ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 font-mono-tech text-[11px] font-medium text-[#059669]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {inspected.lock.unlockTime === 0n ? 'PERMANENT PQ BURN' : 'PQ TERM-LATCH'}
                        </span>
                      ) : (
                        <span className="rounded-full border border-[#E5E7EB] bg-white px-3 py-1 font-mono-tech text-[11px] text-[#6B7280]">
                          Not locked in Ashlatch
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const shareUrl = `${window.location.origin}${window.location.pathname}?tokenId=${inspected.tokenId.toString()}#workspace`;
                          navigator.clipboard.writeText(shareUrl);
                          setCopiedUrl(true);
                          setTimeout(() => setCopiedUrl(false), 2000);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F1115] hover:border-[#0F1115]"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedUrl ? 'Copied' : 'Share'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 overflow-hidden rounded-xl border border-[#ECEEF2] bg-white sm:grid-cols-2">
                    <div className="border-b border-[#ECEEF2] p-3.5 sm:border-r">
                      <div className="text-[11px] text-[#6B7280]">Active liquidity</div>
                      <div className="mt-1 font-mono-tech text-[14px] font-medium text-[#0F1115]">
                        {inspected.liquidity.toLocaleString()}
                      </div>
                    </div>
                    <div className="border-b border-[#ECEEF2] p-3.5">
                      <div className="text-[11px] text-[#6B7280]">Tick range</div>
                      <div className="mt-1 font-mono-tech text-[14px] font-medium text-[#0F1115]">
                        [{inspected.tickLower}, {inspected.tickUpper}]
                      </div>
                    </div>
                    <div className="border-b border-[#ECEEF2] p-3.5 sm:border-b-0 sm:border-r">
                      <div className="text-[11px] text-[#6B7280]">Uncollected {inspected.token0.symbol}</div>
                      <div className="mt-1 font-mono-tech text-[14px] font-medium text-[#0F1115]">
                        {formatTokenUnits(inspected.tokensOwed0, inspected.token0.decimals)} {inspected.token0.symbol}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[11px] text-[#6B7280]">Uncollected {inspected.token1.symbol}</div>
                      <div className="mt-1 font-mono-tech text-[14px] font-medium text-[#0F1115]">
                        {formatTokenUnits(inspected.tokensOwed1, inspected.token1.decimals)} {inspected.token1.symbol}
                      </div>
                    </div>
                  </div>

                  {inspected.lock && (
                    <div className="mt-4 space-y-2 border-t border-[#ECEEF2] pt-4 font-mono-tech text-[12px]">
                      <div className="flex justify-between gap-4">
                        <span className="text-[#6B7280]">SLH-DSA-128s cold root</span>
                        <span className="text-[#0F1115]">{shortHex(inspected.lock.slhPk, 10, 8)}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-[#6B7280]">ML-DSA-65 harvest hash</span>
                        <span className="text-[#0F1115]">{shortHex(inspected.lock.mlDsaPkHash, 10, 8)}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-[#6B7280]">Protocol fee cut</span>
                        <span className="text-[#059669]">
                          {(inspected.lock.feeBps / 100).toFixed(2)}%{' '}
                          {inspected.lock.pqVerifiedAtLock ? '(PQ Verified tier)' : '(Standard tier)'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-[#6B7280]">Unlock policy</span>
                        <span className="text-[#0F1115]">
                          {inspected.lock.unlockTime === 0n
                            ? 'Permanent — no withdraw path'
                            : new Date(Number(inspected.lock.unlockTime) * 1000).toUTCString()}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Active locked positions registry */}
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-[#0F1115]">
                    Active Ashlatch locks ({activeLocks.length})
                  </span>
                  {loadingRegistry && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />}
                </div>
                {activeLocks.length === 0 ? (
                  <p className="mt-2 text-[13px] text-[#6B7280]">
                    {contractDeployed
                      ? 'No active locked LP positions yet — seal the first position in the Lock LP NFT tab.'
                      : 'Active on-chain locks appear here automatically via Ashlatch.getActiveTokenIds() once deployed.'}
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-[#F1F3F5] rounded-xl border border-[#ECEEF2] bg-white">
                    {activeLocks.map((pos) => (
                      <button
                        key={pos.tokenId.toString()}
                        type="button"
                        onClick={() => {
                          setTokenIdInput(pos.tokenId.toString());
                          setInspected(pos);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition hover:bg-[#FAFAFB]"
                      >
                        <div>
                          <div className="text-[13px] font-medium text-[#0F1115]">
                            {pos.token0.symbol} / {pos.token1.symbol}{' '}
                            <span className="font-mono-tech text-[11px] text-[#9CA3AF]">
                              #{pos.tokenId.toString()}
                            </span>
                          </div>
                          <div className="font-mono-tech text-[11px] text-[#6B7280]">
                            SLH root {pos.lock ? shortHex(pos.lock.slhPk, 8, 6) : '—'}
                          </div>
                        </div>
                        <span className="rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 font-mono-tech text-[10px] font-medium text-[#059669]">
                          {pos.lock?.unlockTime === 0n ? 'PERMANENT' : 'TERM-LATCH'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right 5 cols: Live PQSBT + EoaPolicy Wallet Fee-Tier Checker */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFAFB] p-5">
                <div className="text-[14px] font-semibold text-[#0F1115]">Creator PQ Readiness &amp; Fee Tier</div>
                <p className="mt-1 text-[13px] leading-[1.5] text-[#5F6672]">
                  Checks live <span className="font-mono-tech text-[11px]">PQSBT.balanceOf()</span> and{' '}
                  <span className="font-mono-tech text-[11px]">EoaPolicy.isEoaSignDisabled()</span> on chain 196.
                  Upgraded OKX PQ creators receive half the harvest cut (2.5% vs 5.0%).
                </p>

                <form
                  className="mt-4 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleCheckPqAddress();
                  }}
                >
                  <input
                    type="text"
                    value={pqAddrInput}
                    onChange={(e) => setPqAddrInput(e.target.value)}
                    placeholder="0x… X Layer address"
                    className="min-w-0 flex-1 truncate rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 font-mono-tech text-[11.5px] text-[#0F1115] outline-none focus:border-[#2563EB]"
                  />
                  <button
                    type="submit"
                    disabled={pqLoading}
                    className="shrink-0 cursor-pointer rounded-full border border-[#D1D5DB] bg-white px-4 py-2 text-[12px] font-medium text-[#0F1115] transition hover:border-[#0F1115]"
                  >
                    {pqLoading ? '…' : 'Check'}
                  </button>
                </form>

                {pqStatus ? (
                  <div className="mt-4 space-y-2.5">
                    <div className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 border border-[#F1F3F5]">
                      <span className="text-[12px] text-[#5F6672]">PQSBT balance</span>
                      <span className="font-mono-tech text-[12px] font-medium text-[#0F1115]">
                        {pqStatus.pqsbtBalance.toString()} SBT
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 border border-[#F1F3F5]">
                      <span className="text-[12px] text-[#5F6672]">EoaPolicy ECDSA disabled</span>
                      <span className="font-mono-tech text-[12px] font-medium text-[#0F1115]">
                        {pqStatus.eoaSignDisabled ? 'true (ecrecover blocked)' : 'false (classical EOA)'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 border border-[#F1F3F5]">
                      <span className="text-[12px] text-[#5F6672]">Applicable harvest cut</span>
                      <span
                        className={`font-mono-tech text-[12px] font-semibold ${
                          pqStatus.applicableFeeBps === 250 ? 'text-[#059669]' : 'text-[#0F1115]'
                        }`}
                      >
                        {(pqStatus.applicableFeeBps / 100).toFixed(2)}% (0% on principal)
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-[12px] text-[#9CA3AF]">
                    Enter any X Layer address (or connect OKX Wallet) to inspect live PQ tier eligibility.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: LOCK LP NFT */}
        {activeTab === 'lock' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-6">
              <div>
                <div className="text-[13px] font-medium text-[#0F1115]">1. Select Uniswap V3 LP NFT &amp; mode</div>
                <input
                  type="text"
                  value={lockTokenId}
                  onChange={(e) => setLockTokenId(e.target.value)}
                  placeholder="Owned Uniswap V3 tokenId"
                  className="weir-well mt-2.5 w-full border border-transparent px-4 py-2.5 font-mono-tech text-[13px] text-[#0F1115] outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setLockMode('burn')}
                  className={`cursor-pointer rounded-xl border p-4 text-left transition ${
                    lockMode === 'burn'
                      ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                      : 'border-[#E5E7EB] bg-white hover:border-[#9CA3AF]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#0F1115]">
                    <Flame className="h-4 w-4 text-[#2563EB]" />
                    Burn &amp; Earn Forever
                  </div>
                  <p className="mt-1 text-[12px] text-[#5F6672]">
                    unlockTime = 0. Principal can never be withdrawn; harvest fees forever.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setLockMode('term')}
                  className={`cursor-pointer rounded-xl border p-4 text-left transition ${
                    lockMode === 'term'
                      ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                      : 'border-[#E5E7EB] bg-white hover:border-[#9CA3AF]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#0F1115]">
                    <Lock className="h-4 w-4 text-[#2563EB]" />
                    Term-Latch
                  </div>
                  <p className="mt-1 text-[12px] text-[#5F6672]">
                    Fixed unlock date; withdrawable via SLH-DSA-128s or upgradeable to permanent burn.
                  </p>
                </button>
              </div>

              {lockMode === 'term' && (
                <div>
                  <label className="text-[12px] font-medium text-[#5F6672]">Lock duration (days)</label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={termDays}
                    onChange={(e) => setTermDays(e.target.value)}
                    className="weir-well mt-1.5 w-full px-4 py-2 font-mono-tech text-[13px] text-[#0F1115] outline-none"
                  />
                </div>
              )}

              <div className="border-t border-[#F1F3F5] pt-5">
                <div className="text-[13px] font-medium text-[#0F1115]">
                  2. Generate dual post-quantum keys locally
                </div>
                <p className="mt-1 text-[12px] text-[#5F6672]">
                  Uses browser CSPRNG + vendored <span className="font-mono-tech">xlayer-pqc</span>. You must download
                  your keybundle backup before sealing.
                </p>
                <div className="mt-3 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleGenerateBundle}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-4 py-2 text-[12px] font-medium text-[#0F1115] transition hover:border-[#0F1115]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {keyBundle ? 'Regenerate keybundle' : 'Generate PQ keybundle'}
                  </button>
                  {keyBundle && (
                    <button
                      type="button"
                      onClick={() => downloadBundle(keyBundle)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-[12px] font-medium text-white transition hover:bg-[#1D4ED8]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {backupDownloaded ? 'Backup saved ✓' : 'Download backup JSON'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFAFB] p-5">
                <div className="text-[13px] font-semibold text-[#0F1115]">Seal summary &amp; Proof-of-Possession</div>
                {keyBundle ? (
                  <div className="mt-3 divide-y divide-[#ECEEF2] rounded-xl border border-[#ECEEF2] bg-white font-mono-tech text-[11.5px]">
                    <div className="flex items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-[0.03em] text-[#6B7280]">
                          SLH-DSA-128s Cold Root (32 B)
                        </div>
                        <div className="mt-1 truncate text-[#0F1115]">
                          {shortHex(keyBundle.slhDsa.publicKeyHex, 14, 12)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(keyBundle.slhDsa.publicKeyHex)}
                        className="shrink-0 cursor-pointer rounded-lg border border-[#E5E7EB] p-1.5 text-[#5F6672] hover:text-[#0F1115]"
                        aria-label="Copy SLH-DSA public key"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-[0.03em] text-[#6B7280]">
                          keccak256(ML-DSA-65 Harvest Key)
                        </div>
                        <div className="mt-1 truncate text-[#0F1115]">
                          {shortHex(keyBundle.mlDsa.publicKeyHash, 14, 12)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(keyBundle.mlDsa.publicKeyHash)}
                        className="shrink-0 cursor-pointer rounded-lg border border-[#E5E7EB] p-1.5 text-[#5F6672] hover:text-[#0F1115]"
                        aria-label="Copy ML-DSA key hash"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-[13px] text-[#6B7280]">
                    Generate a local keybundle to preview your 32-byte SLH-DSA cold root and ML-DSA harvest key hash.
                  </p>
                )}

                {lockStatus && (
                  <div className="mt-4 rounded-xl bg-[#EFF6FF] px-3.5 py-2.5 text-[12px] text-[#1D4ED8]">
                    {lockStatus}
                  </div>
                )}
                {lockError && (
                  <div className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">{lockError}</div>
                )}
                {lockTxHash && (
                  <a
                    href={`${XLAYER_EXPLORER}/tx/${lockTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex items-center gap-1.5 font-mono-tech text-[12px] font-medium text-[#059669] hover:underline"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    View PQ-badged lock tx on OKX Explorer
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={handleLockPosition}
                  disabled={lockBusy || !keyBundle || !backupDownloaded}
                  className="mt-5 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0F1115] px-5 py-3 text-[13px] font-medium text-white transition hover:bg-[#232730] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {lockBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flame className="h-4 w-4" />}
                  {lockBusy
                    ? 'Signing SLH-DSA PoP & sealing…'
                    : lockMode === 'burn'
                      ? 'Approve & Burn LP Permanently'
                      : `Approve & Term-Latch (${termDays}d)`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: HARVEST & KEY OPS */}
        {activeTab === 'harvest' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-6">
              <div>
                <div className="text-[13px] font-medium text-[#0F1115]">1. Load Ashlatch keybundle (browser only)</div>
                <label className="mt-2 flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-[#D1D5DB] bg-[#FAFAFB] px-4 py-3 text-[13px] text-[#5F6672] transition hover:border-[#2563EB]">
                  <span className="inline-flex items-center gap-2">
                    <Upload className="h-4 w-4 text-[#2563EB]" />
                    {loadedBundle
                      ? `Loaded root ${shortHex(loadedBundle.slhDsa.publicKeyHex, 8, 6)}`
                      : 'Choose ashlatch-keys-*.json file'}
                  </span>
                  <span className="font-mono-tech text-[11px] text-[#9CA3AF]">Local only</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => handleUploadBundle(e.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium text-[#5F6672]">Locked tokenId</label>
                  <input
                    type="text"
                    value={opsTokenId}
                    onChange={(e) => setOpsTokenId(e.target.value)}
                    placeholder="e.g. 87423"
                    className="weir-well mt-1.5 w-full px-3.5 py-2.5 font-mono-tech text-[13px] text-[#0F1115] outline-none"
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium text-[#5F6672]">Action</label>
                  <select
                    value={opsAction}
                    onChange={(e) => {
                      const next = e.target.value as typeof opsAction;
                      setOpsAction(next);
                      setSubmitMode(next === 'harvest' ? 'relayer' : 'wallet');
                    }}
                    className="weir-well mt-1.5 w-full px-3.5 py-2.5 text-[13px] text-[#0F1115] outline-none"
                  >
                    <option value="harvest">Harvest fees (ML-DSA-65)</option>
                    <option value="rotate">Rotate harvest key (SLH-DSA)</option>
                    <option value="extend">Extend Term-Latch (SLH-DSA)</option>
                    <option value="burnForever">Burn Forever (SLH-DSA)</option>
                    <option value="withdraw">Withdraw expired (SLH-DSA)</option>
                  </select>
                </div>
              </div>

              {(opsAction === 'harvest' || opsAction === 'withdraw') && (
                <div>
                  <label className="text-[12px] font-medium text-[#5F6672]">
                    Destination address (any fresh EVM wallet — zero OKB needed with relayer)
                  </label>
                  <input
                    type="text"
                    value={recipientInput}
                    onChange={(e) => setRecipientInput(e.target.value)}
                    placeholder="0x…"
                    className="weir-well mt-1.5 w-full px-3.5 py-2.5 font-mono-tech text-[13px] text-[#0F1115] outline-none"
                  />
                </div>
              )}

              {opsAction === 'harvest' && (
                <div className="flex items-center gap-5 text-[12px] text-[#5F6672]">
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={collectToken0}
                      onChange={(e) => setCollectToken0(e.target.checked)}
                    />
                    Collect token0
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={collectToken1}
                      onChange={(e) => setCollectToken1(e.target.checked)}
                    />
                    Collect token1
                  </label>
                </div>
              )}

              {opsAction === 'extend' && (
                <div>
                  <label className="text-[12px] font-medium text-[#5F6672]">Additional lock days</label>
                  <input
                    type="number"
                    min={1}
                    value={extendDays}
                    onChange={(e) => setExtendDays(e.target.value)}
                    className="weir-well mt-1.5 w-full px-3.5 py-2 font-mono-tech text-[13px] text-[#0F1115] outline-none"
                  />
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFAFB] p-5">
                <div className="text-[13px] font-semibold text-[#0F1115]">Submission mode</div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSubmitMode('relayer')}
                    className={`cursor-pointer rounded-xl border px-3.5 py-3 text-left text-[12px] transition ${
                      submitMode === 'relayer'
                        ? 'border-[#2563EB] bg-white text-[#0F1115]'
                        : 'border-[#E5E7EB] bg-transparent text-[#6B7280]'
                    }`}
                  >
                    <div className="font-semibold">Gasless Relayer</div>
                    <div className="mt-0.5 text-[11px] text-[#6B7280]">Fee-bearing harvest · /api/relay</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubmitMode('wallet')}
                    className={`cursor-pointer rounded-xl border px-3.5 py-3 text-left text-[12px] transition ${
                      submitMode === 'wallet'
                        ? 'border-[#2563EB] bg-white text-[#0F1115]'
                        : 'border-[#E5E7EB] bg-transparent text-[#6B7280]'
                    }`}
                  >
                    <div className="font-semibold">Direct Wallet Tx</div>
                    <div className="mt-0.5 text-[11px] text-[#6B7280]">Submit from connected EOA</div>
                  </button>
                </div>

                {opsStatus && (
                  <div className="mt-4 rounded-xl bg-[#EFF6FF] px-3.5 py-2.5 text-[12px] text-[#1D4ED8]">
                    {opsStatus}
                  </div>
                )}
                {opsError && (
                  <div className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">{opsError}</div>
                )}
                {opsTxHash && (
                  <a
                    href={`${XLAYER_EXPLORER}/tx/${opsTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex items-center gap-1.5 font-mono-tech text-[12px] font-medium text-[#059669] hover:underline"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    View PQ-badged transaction on OKX Explorer
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={handleExecuteKeyOp}
                  disabled={opsBusy || !loadedBundle}
                  className="mt-5 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0F1115] px-5 py-3 text-[13px] font-medium text-white transition hover:bg-[#232730] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {opsBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  {opsBusy
                    ? 'Signing & broadcasting…'
                    : opsAction === 'harvest'
                      ? 'Sign with ML-DSA-65 & Harvest Fees'
                      : 'Sign with SLH-DSA-128s & Execute'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
