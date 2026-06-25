import { useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Blocks,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileCheck2,
  Fingerprint,
  FlaskConical,
  History,
  KeyRound,
  Leaf,
  Link,
  QrCode,
  RefreshCcw,
  Search,
  ShieldCheck,
  Sprout,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { buildMerkleTree } from "./services/merkle";
import { generateDID, signData, type KeyPairData } from "./services/did";
import { getFromIPFS, uploadToIPFS } from "./services/ipfs";
import {
  clearLedger,
  getAllPassports,
  getBlockchain,
  getPassportState,
  getPendingTransactions,
  initBlockchain,
  minePendingTransactions,
  submitTransaction,
  type PassportState,
  type SignatureRecord,
} from "./services/blockchain";

type Tab = "overview" | "farmer" | "htx" | "lab" | "contract" | "verify";

type FarmingLog = {
  id: string;
  eventTime: string;
  category: "pesticide" | "fertilizer" | "care";
  inputName: string;
  dosage: string;
  phiDays: number;
  gps: string;
  evidence: string;
  status: "PENDING_HTX" | "VERIFIED";
};

const INPUT_CATALOG = [
  { category: "pesticide" as const, inputName: "Abamectin 3.6EC", phiDays: 7 },
  { category: "pesticide" as const, inputName: "Alpha-Cypermethrin 10EC", phiDays: 14 },
  { category: "fertilizer" as const, inputName: "Phân hữu cơ Humic", phiDays: 0 },
  { category: "care" as const, inputName: "Tỉa cành và vệ sinh vườn", phiDays: 0 },
];

const initialLogs: FarmingLog[] = [
  {
    id: "LOG-001",
    eventTime: "2026-06-01",
    category: "fertilizer",
    inputName: "Phân hữu cơ Humic",
    dosage: "12 kg/sào",
    phiDays: 0,
    gps: "20.9036, 106.4142",
    evidence: "Ảnh bao bì phân bón và khu vực bón",
    status: "PENDING_HTX",
  },
  {
    id: "LOG-002",
    eventTime: "2026-06-08",
    category: "pesticide",
    inputName: "Abamectin 3.6EC",
    dosage: "40 ml/bình",
    phiDays: 7,
    gps: "20.9036, 106.4142",
    evidence: "Ảnh vỏ chai thuốc và luống vải",
    status: "PENDING_HTX",
  },
  {
    id: "LOG-003",
    eventTime: "2026-06-12",
    category: "care",
    inputName: "Tỉa cành và vệ sinh vườn",
    dosage: "1 lần",
    phiDays: 0,
    gps: "20.9036, 106.4142",
    evidence: "Ảnh hiện trạng vườn sau chăm sóc",
    status: "PENDING_HTX",
  },
];

const batchBase = {
  batchId: "TH-LYCHEE-2026-001",
  productName: "Vải thiều Thanh Hà OCOP",
  plantingAreaCode: "VN-HD-THANHHA-OCOP-09",
  harvestDate: "2026-06-20",
  weightKg: 5000,
};

function statusLabel(status?: PassportState["status"]) {
  const map = {
    CREATED: "Nông dân đã ký",
    VERIFIED: "HTX đã duyệt",
    CERTIFIED: "Lab đã cấp VC",
    MINTED: "Đã đúc hộ chiếu NFT",
    REJECTED: "Smart Contract từ chối",
    IMPORTED: "Đã thông quan",
  };
  return status ? map[status] : "Chưa đăng ký";
}

function getStatusClass(status?: PassportState["status"]) {
  if (status === "MINTED" || status === "IMPORTED") return "badge-success";
  if (status === "REJECTED") return "badge-danger";
  if (status === "CERTIFIED") return "badge-info";
  if (status === "VERIFIED") return "badge-warning";
  return "badge-secondary";
}

function shortHash(value?: string) {
  if (!value) return "Chưa có";
  return `${value.slice(0, 10)}...${value.slice(-8)}`;
}

function buildEpcisDocument(logs: FarmingLog[], farmerDid: string, htxDid?: string) {
  const epc = `urn:epc:id:sgtin:893.${batchBase.batchId}`;
  return {
    "@context": "https://ref.gs1.org/standards/epcis/2.0.0/epcis-context.jsonld",
    type: "EPCISDocument",
    schemaVersion: "2.0",
    creationDate: new Date().toISOString(),
    epcisBody: {
      eventList: logs.map((log) => ({
        type: "ObjectEvent",
        eventTime: new Date(log.eventTime).toISOString(),
        eventTimeZoneOffset: "+07:00",
        epcList: [epc],
        action: "OBSERVE",
        bizStep:
          log.category === "pesticide"
            ? "urn:gs1:epcis:bizstep:spraying"
            : log.category === "fertilizer"
              ? "urn:gs1:epcis:bizstep:fertilizing"
              : "urn:gs1:epcis:bizstep:inspecting",
        disposition: "urn:gs1:epcis:disp:in_progress",
        readPoint: { id: `geo:${log.gps}` },
        extension: {
          inputName: log.inputName,
          dosage: log.dosage,
          phiDays: log.phiDays,
          farmerDid,
          htxDid,
        },
      })),
    },
  };
}

function buildCredential(params: {
  farmerDid: string;
  htxDid: string;
  labDid: string;
  farmingDiaryCID: string;
  labReportCID: string;
}) {
  return {
    "@context": ["https://www.w3.org/2018/credentials/v1"],
    id: `urn:ocop:vc:${batchBase.batchId}`,
    type: ["VerifiableCredential", "OCOPMRLCredential"],
    issuer: params.labDid,
    issuanceDate: new Date().toISOString(),
    credentialSubject: {
      id: `urn:ocop:batch:${batchBase.batchId}`,
      productName: batchBase.productName,
      origin: "Thanh Hà, Hải Dương, Việt Nam",
      plantingAreaCode: batchBase.plantingAreaCode,
      harvestDate: batchBase.harvestDate,
      farmerDid: params.farmerDid,
      htxDid: params.htxDid,
      farmingDiaryCID: params.farmingDiaryCID,
      labReportCID: params.labReportCID,
      mrlsTestStatus: "PASSED",
      targetMarkets: ["EU", "Japan", "Australia"],
    },
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [keys, setKeys] = useState<{
    farmer: KeyPairData;
    htx: KeyPairData;
    lab: KeyPairData;
    customs: KeyPairData;
  } | null>(null);
  const [logs, setLogs] = useState<FarmingLog[]>(initialLogs);
  const [selectedInput, setSelectedInput] = useState(0);
  const [eventTime, setEventTime] = useState("2026-06-10");
  const [dosage, setDosage] = useState("35 ml/bình");
  const [passport, setPassport] = useState<PassportState | null>(null);
  const [farmingCID, setFarmingCID] = useState<string>("");
  const [labCID, setLabCID] = useState<string>("");
  const [verifyBatchId, setVerifyBatchId] = useState(batchBase.batchId);
  const [verification, setVerification] = useState<{
    found: boolean;
    merkleMatch: boolean;
    phiOk: boolean;
    signatureCount: number;
    localRoot?: string;
    chainRoot?: string;
  } | null>(null);
  const [isMining, setIsMining] = useState(false);
  const [, forceRender] = useState(0);

  useEffect(() => {
    initBlockchain();
    void loadKeys();
    refreshPassport();
  }, []);

  const pendingTransactions = getPendingTransactions();
  const allPassports = getAllPassports();
  const chain = getBlockchain();

  const latestPayload = useMemo(() => {
    return farmingCID ? getFromIPFS<any>(farmingCID) : null;
  }, [farmingCID, passport?.updatedAt]);

  async function loadKeys() {
    const saved = localStorage.getItem("ocop_keypairs_v2");
    if (saved) {
      setKeys(JSON.parse(saved));
      return;
    }

    const generated = {
      farmer: await generateDID("farmer", "nong-dan-nguyen-van-a"),
      htx: await generateDID("tech", "htx-thanh-ha"),
      lab: await generateDID("inspector", "eurofins-vietnam"),
      customs: await generateDID("importer", "customs-eu"),
    };
    localStorage.setItem("ocop_keypairs_v2", JSON.stringify(generated));
    setKeys(generated);
  }

  function refreshPassport() {
    setPassport(getPassportState(batchBase.batchId));
    forceRender((value) => value + 1);
  }

  function addLog() {
    const item = INPUT_CATALOG[selectedInput];
    setLogs((current) => [
      ...current,
      {
        id: `LOG-${String(current.length + 1).padStart(3, "0")}`,
        eventTime,
        category: item.category,
        inputName: item.inputName,
        dosage,
        phiDays: item.phiDays,
        gps: "20.9036, 106.4142",
        evidence: "Ảnh chụp trực tiếp tại vườn",
        status: "PENDING_HTX",
      },
    ]);
  }

  async function registerBatch() {
    if (!keys) return;
    const merkle = await buildMerkleTree(logs);
    const epcisDocument = buildEpcisDocument(logs, keys.farmer.did);
    const payload = {
      ...batchBase,
      farmerDid: keys.farmer.did,
      logs,
      epcisDocument,
      merkleRoot: merkle.root,
    };
    const signature = await signData(payload, keys.farmer.privateKeyJwk);
    const cid = await uploadToIPFS({
      ...payload,
      signatures: [{ signerDid: keys.farmer.did, signature, role: "farmer" }],
    });
    setFarmingCID(cid);
    await submitTransaction({
      sender: keys.farmer.did,
      action: "REGISTER_BATCH",
      batchId: batchBase.batchId,
      ipfsHash: cid,
      signatures: [{ signerDid: keys.farmer.did, signature, role: "farmer" }],
    });
    refreshPassport();
  }

  async function htxCoSign() {
    if (!keys || !farmingCID) return;
    const source = getFromIPFS<any>(farmingCID);
    if (!source) return;

    const verifiedLogs = logs.map((log) => ({ ...log, status: "VERIFIED" as const }));
    const merkle = await buildMerkleTree(verifiedLogs);
    const payload = {
      ...source,
      htxDid: keys.htx.did,
      logs: verifiedLogs,
      epcisDocument: buildEpcisDocument(verifiedLogs, keys.farmer.did, keys.htx.did),
      merkleRoot: merkle.root,
    };
    const signature = await signData(payload, keys.htx.privateKeyJwk);
    const signatures = [
      ...(source.signatures ?? []),
      { signerDid: keys.htx.did, signature, role: "htx" },
    ] as SignatureRecord[];
    const cid = await uploadToIPFS({ ...payload, signatures });

    setLogs(verifiedLogs);
    setFarmingCID(cid);
    await submitTransaction({
      sender: keys.htx.did,
      action: "CO_SIGN_BATCH",
      batchId: batchBase.batchId,
      ipfsHash: cid,
      signatures,
    });
    refreshPassport();
  }

  async function issueLabCredential() {
    if (!keys || !farmingCID) return;
    const source = getFromIPFS<any>(farmingCID);
    if (!source) return;

    const labReport = {
      reportNo: "MRL-EU-2026-1188",
      method: "LC-MS/MS",
      conclusion: "Đạt ngưỡng dư lượng thuốc BVTV cho thị trường EU và Nhật Bản",
      issuedBy: "Eurofins Vietnam",
      issuedAt: new Date().toISOString(),
    };
    const labReportCID = await uploadToIPFS(labReport);
    const credential = buildCredential({
      farmerDid: keys.farmer.did,
      htxDid: keys.htx.did,
      labDid: keys.lab.did,
      farmingDiaryCID: farmingCID,
      labReportCID,
    });
    const labSignature = await signData(credential, keys.lab.privateKeyJwk);
    const signedCredential = {
      ...credential,
      proof: {
        type: "JsonWebSignature2020",
        created: new Date().toISOString(),
        proofPurpose: "assertionMethod",
        verificationMethod: `${keys.lab.did}#key-1`,
        jws: labSignature,
      },
    };
    const labCredentialCID = await uploadToIPFS(signedCredential);
    const signatures = [
      ...(source.signatures ?? []),
      { signerDid: keys.lab.did, signature: labSignature, role: "lab" },
    ] as SignatureRecord[];
    const cid = await uploadToIPFS({
      ...source,
      labDid: keys.lab.did,
      labReportCID,
      labCredentialCID,
      verifiableCredential: signedCredential,
      signatures,
    });

    setLabCID(labCredentialCID);
    setFarmingCID(cid);
    await submitTransaction({
      sender: keys.lab.did,
      action: "ATTACH_LAB_VC",
      batchId: batchBase.batchId,
      ipfsHash: cid,
      signatures,
    });
    refreshPassport();
  }

  async function mintPassport() {
    if (!keys || !farmingCID) return;
    const source = getFromIPFS<any>(farmingCID);
    if (!source) return;

    await submitTransaction({
      sender: keys.htx.did,
      action: "MINT_PASSPORT",
      batchId: batchBase.batchId,
      ipfsHash: farmingCID,
      signatures: source.signatures ?? [],
    });
    refreshPassport();
  }

  async function confirmImport() {
    if (!keys || !passport) return;
    const signature = await signData(
      { action: "CONFIRM_IMPORT", batchId: batchBase.batchId, tokenId: passport.tokenId },
      keys.customs.privateKeyJwk,
    );
    await submitTransaction({
      sender: keys.customs.did,
      action: "CONFIRM_IMPORT",
      batchId: batchBase.batchId,
      ipfsHash: passport.ipfsHash,
      signatures: [{ signerDid: keys.customs.did, signature, role: "customs" }],
    });
    refreshPassport();
  }

  async function mineBlock() {
    setIsMining(true);
    await minePendingTransactions();
    setIsMining(false);
    refreshPassport();
  }

  async function runVerification() {
    const found = getPassportState(verifyBatchId);
    if (!found) {
      setVerification({ found: false, merkleMatch: false, phiOk: false, signatureCount: 0 });
      return;
    }

    const payload = getFromIPFS<any>(found.ipfsHash);
    const merkle = await buildMerkleTree(payload?.logs ?? []);
    const phiOk = found.phiViolations.length === 0;

    setVerification({
      found: true,
      merkleMatch: merkle.root === found.merkleRoot,
      phiOk,
      signatureCount: found.signatures.length,
      localRoot: merkle.root,
      chainRoot: found.merkleRoot,
    });
  }

  function resetDemo() {
    clearLedger();
    setLogs(initialLogs);
    setFarmingCID("");
    setLabCID("");
    setPassport(null);
    setVerification(null);
    void loadKeys();
    refreshPassport();
  }

  const canRegister = keys && pendingTransactions.length === 0 && !passport;
  const canHtxSign = keys && farmingCID && passport?.status === "CREATED";
  const canLabSign = keys && farmingCID && passport?.status === "VERIFIED";
  const canMint = keys && farmingCID && passport?.status === "CERTIFIED";
  const canImport = keys && passport?.status === "MINTED";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <ShieldCheck />
          <div>
            <strong>OCOP Digital Passport</strong>
            <span>Blockchain, DID, IPFS cho vải thiều Thanh Hà</span>
          </div>
        </div>
        <nav className="nav-tabs">
          <button className={activeTab === "overview" ? "active" : ""} onClick={() => setActiveTab("overview")}>
            <Blocks size={17} /> Tổng quan
          </button>
          <button className={activeTab === "farmer" ? "active" : ""} onClick={() => setActiveTab("farmer")}>
            <Sprout size={17} /> Nông dân
          </button>
          <button className={activeTab === "htx" ? "active" : ""} onClick={() => setActiveTab("htx")}>
            <ClipboardCheck size={17} /> HTX
          </button>
          <button className={activeTab === "lab" ? "active" : ""} onClick={() => setActiveTab("lab")}>
            <FlaskConical size={17} /> Lab
          </button>
          <button className={activeTab === "contract" ? "active" : ""} onClick={() => setActiveTab("contract")}>
            <Database size={17} /> Smart Contract
          </button>
          <button className={activeTab === "verify" ? "active" : ""} onClick={() => setActiveTab("verify")}>
            <QrCode size={17} /> Truy xuất
          </button>
        </nav>
      </header>

      <main className="workspace">
        <section className="status-strip">
          <div>
            <small>Lô hàng</small>
            <strong>{batchBase.batchId}</strong>
          </div>
          <div>
            <small>Vùng trồng</small>
            <strong>{batchBase.plantingAreaCode}</strong>
          </div>
          <div>
            <small>Trạng thái</small>
            <span className={`badge ${getStatusClass(passport?.status)}`}>{statusLabel(passport?.status)}</span>
          </div>
          <div>
            <small>Token NFT</small>
            <strong>{passport?.tokenId ? `#${passport.tokenId}` : "Chưa đúc"}</strong>
          </div>
          <button className="icon-button" title="Làm mới dữ liệu" onClick={refreshPassport}>
            <RefreshCcw size={18} />
          </button>
        </section>

        {activeTab === "overview" && (
          <section className="content-grid">
            <div className="panel span-7">
              <div className="panel-title">
                <Leaf />
                <h2>Quy trình hộ chiếu số</h2>
              </div>
              <div className="flow">
                {[
                  ["UC-01", "Cấp DID", keys?.farmer.did],
                  ["UC-02", "Nông dân ký nhật ký", farmingCID],
                  ["UC-03", "HTX kiểm duyệt chéo", passport?.htxDid],
                  ["UC-04", "Lab cấp VC", labCID],
                  ["UC-05", "Mint NFT", passport?.tokenId ? `Token #${passport.tokenId}` : ""],
                  ["UC-06", "Quét QR xác thực", passport?.status === "IMPORTED" ? "Đã thông quan" : ""],
                ].map(([id, label, value]) => (
                  <div className={`flow-step ${value ? "done" : ""}`} key={id}>
                    <span>{id}</span>
                    <strong>{label}</strong>
                    <small>{value ? shortHash(String(value)) : "Đang chờ"}</small>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel span-5">
              <div className="panel-title">
                <KeyRound />
                <h2>Định danh DID</h2>
              </div>
              <div className="identity-list">
                <IdentityRow label="Nông dân" value={keys?.farmer.did} />
                <IdentityRow label="HTX" value={keys?.htx.did} />
                <IdentityRow label="Phòng Lab" value={keys?.lab.did} />
                <IdentityRow label="Hải quan" value={keys?.customs.did} />
              </div>
            </div>

            <div className="panel span-12">
              <div className="panel-title">
                <History />
                <h2>Lịch sử nghiệp vụ</h2>
              </div>
              <HistoryList passport={passport} />
            </div>
          </section>
        )}

        {activeTab === "farmer" && (
          <section className="content-grid">
            <div className="panel span-5">
              <div className="panel-title">
                <Sprout />
                <h2>Ghi nhật ký canh tác</h2>
              </div>
              <div className="form-stack">
                <label>Hoạt động</label>
                <select value={selectedInput} onChange={(event) => setSelectedInput(Number(event.target.value))}>
                  {INPUT_CATALOG.map((item, index) => (
                    <option value={index} key={item.inputName}>
                      {item.inputName} - PHI {item.phiDays} ngày
                    </option>
                  ))}
                </select>
                <label>Ngày thực hiện</label>
                <input type="date" value={eventTime} onChange={(event) => setEventTime(event.target.value)} />
                <label>Liều lượng</label>
                <input value={dosage} onChange={(event) => setDosage(event.target.value)} />
                <button className="primary-button" onClick={addLog}>
                  <UploadCloud size={18} /> Thêm bản ghi
                </button>
              </div>
            </div>

            <div className="panel span-7">
              <div className="panel-title">
                <Fingerprint />
                <h2>Ký số nhật ký và gửi lên IPFS</h2>
              </div>
              <LogTable logs={logs} />
              <div className="action-row">
                <button className="primary-button" disabled={!canRegister} onClick={registerBatch}>
                  <Fingerprint size={18} /> Ký bằng DID nông dân
                </button>
                <span className="muted">CID nhật ký: {shortHash(farmingCID)}</span>
              </div>
            </div>
          </section>
        )}

        {activeTab === "htx" && (
          <section className="content-grid">
            <div className="panel span-8">
              <div className="panel-title">
                <ClipboardCheck />
                <h2>Kiểm duyệt chéo thực địa</h2>
              </div>
              <LogTable logs={logs} />
              <div className="review-box">
                <strong>Luật duyệt</strong>
                <p>HTX chỉ đồng ký khi ảnh minh chứng, GPS, kho vật tư và hiện trạng vườn khớp với khai báo.</p>
              </div>
              <button className="primary-button" disabled={!canHtxSign} onClick={htxCoSign}>
                <BadgeCheck size={18} /> Đồng ký và chuyển VERIFIED
              </button>
            </div>
            <div className="panel span-4">
              <StateCard passport={passport} />
            </div>
          </section>
        )}

        {activeTab === "lab" && (
          <section className="content-grid">
            <div className="panel span-7">
              <div className="panel-title">
                <FlaskConical />
                <h2>Verifiable Credential kiểm định</h2>
              </div>
              <div className="certificate-preview">
                <FileCheck2 size={40} />
                <strong>MRL-EU-2026-1188</strong>
                <p>Kết quả LC-MS/MS: đạt ngưỡng dư lượng thuốc BVTV cho EU, Nhật Bản và Úc.</p>
                <span>Issuer: {keys?.lab.did}</span>
              </div>
              <button className="primary-button" disabled={!canLabSign} onClick={issueLabCredential}>
                <Fingerprint size={18} /> Lab ký VC và pin IPFS
              </button>
            </div>
            <div className="panel span-5">
              <div className="panel-title">
                <Link />
                <h2>CID lưu trữ</h2>
              </div>
              <DataRow label="Farming diary CID" value={farmingCID} />
              <DataRow label="Lab VC CID" value={labCID || passport?.labCredentialCID} />
              <DataRow label="Merkle Root" value={passport?.merkleRoot ?? latestPayload?.merkleRoot} />
            </div>
          </section>
        )}

        {activeTab === "contract" && (
          <section className="content-grid">
            <div className="panel span-5">
              <div className="panel-title">
                <Database />
                <h2>Mempool</h2>
              </div>
              {pendingTransactions.length === 0 ? (
                <p className="empty">Không có giao dịch chờ xử lý.</p>
              ) : (
                <div className="tx-list">
                  {pendingTransactions.map((tx) => (
                    <div className="tx-card" key={tx.txId}>
                      <strong>{tx.action}</strong>
                      <span>{shortHash(tx.txId)}</span>
                      <small>{tx.signatures.length} chữ ký</small>
                    </div>
                  ))}
                </div>
              )}
              <button className="blockchain-button" disabled={!pendingTransactions.length || isMining} onClick={mineBlock}>
                <Blocks size={18} /> {isMining ? "Đang ghi block..." : "Ghi block"}
              </button>
              <button className="secondary-button" onClick={resetDemo}>
                <RefreshCcw size={18} /> Khởi tạo lại demo
              </button>
            </div>

            <div className="panel span-7">
              <div className="panel-title">
                <ShieldCheck />
                <h2>Mint hộ chiếu số</h2>
              </div>
              <StateCard passport={passport} />
              <div className="action-row">
                <button className="primary-button" disabled={!canMint} onClick={mintPassport}>
                  <CheckCircle2 size={18} /> Chạy mintPassport
                </button>
                <button className="secondary-button" disabled={!canImport} onClick={confirmImport}>
                  <QrCode size={18} /> Hải quan xác nhận
                </button>
              </div>
              {passport?.phiViolations.length ? (
                <div className="alert-danger">
                  <XCircle size={18} />
                  <div>
                    <strong>Smart Contract từ chối</strong>
                    {passport.phiViolations.map((item) => (
                      <p key={item}>{item}</p>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="panel span-12">
              <div className="panel-title">
                <Blocks />
                <h2>Blockchain ledger</h2>
              </div>
              <div className="block-list">
                {chain
                  .slice()
                  .reverse()
                  .map((block) => (
                    <div className="block-card" key={block.hash}>
                      <strong>Block #{block.index}</strong>
                      <span>{shortHash(block.hash)}</span>
                      <small>{block.transactions.length} giao dịch</small>
                    </div>
                  ))}
              </div>
            </div>
          </section>
        )}

        {activeTab === "verify" && (
          <section className="content-grid">
            <div className="panel span-5">
              <div className="panel-title">
                <QrCode />
                <h2>Quét QR / TokenID</h2>
              </div>
              <div className="qr-box">
                <QrCode size={96} />
                <span>{batchBase.batchId}</span>
              </div>
              <label>Mã lô hàng</label>
              <input value={verifyBatchId} onChange={(event) => setVerifyBatchId(event.target.value)} />
              <button className="primary-button" onClick={runVerification}>
                <Search size={18} /> Xác thực độc lập
              </button>
            </div>
            <div className="panel span-7">
              <div className="panel-title">
                <ShieldCheck />
                <h2>Kết quả zero-trust</h2>
              </div>
              {!verification ? (
                <p className="empty">Chưa chạy kiểm tra.</p>
              ) : !verification.found ? (
                <ResultCard ok={false} title="Không tìm thấy hộ chiếu" detail="BatchID chưa tồn tại trên ledger." />
              ) : (
                <>
                  <ResultCard
                    ok={verification.merkleMatch && verification.phiOk}
                    title={verification.merkleMatch && verification.phiOk ? "Dữ liệu hợp lệ" : "Dữ liệu không đạt"}
                    detail="Trình duyệt tự tính lại Merkle Root từ dữ liệu IPFS và so với Root on-chain."
                  />
                  <DataRow label="Local Merkle Root" value={verification.localRoot} />
                  <DataRow label="On-chain Merkle Root" value={verification.chainRoot} />
                  <DataRow label="Số chữ ký" value={`${verification.signatureCount}`} />
                  <DataRow label="PHI" value={verification.phiOk ? "Đạt" : "Không đạt"} />
                </>
              )}
            </div>

            <div className="panel span-12">
              <div className="panel-title">
                <Database />
                <h2>Danh sách hộ chiếu</h2>
              </div>
              <div className="passport-grid">
                {allPassports.map((item) => (
                  <StateCard passport={item} key={item.batchId} />
                ))}
                {allPassports.length === 0 ? <p className="empty">Chưa có hộ chiếu nào.</p> : null}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function IdentityRow({ label, value }: { label: string; value?: string }) {
  return (
    <div className="identity-row">
      <span>{label}</span>
      <code>{value ?? "Đang tạo DID..."}</code>
    </div>
  );
}

function DataRow({ label, value }: { label: string; value?: string | number }) {
  return (
    <div className="data-row">
      <span>{label}</span>
      <code>{value ? String(value) : "Chưa có"}</code>
    </div>
  );
}

function LogTable({ logs }: { logs: FarmingLog[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Mã</th>
            <th>Ngày</th>
            <th>Hoạt động</th>
            <th>PHI</th>
            <th>Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => (
            <tr key={log.id}>
              <td>{log.id}</td>
              <td>{log.eventTime}</td>
              <td>
                <strong>{log.inputName}</strong>
                <small>{log.evidence}</small>
              </td>
              <td>{log.phiDays} ngày</td>
              <td>
                <span className={`badge ${log.status === "VERIFIED" ? "badge-success" : "badge-warning"}`}>
                  {log.status === "VERIFIED" ? "Đã duyệt" : "Chờ HTX"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StateCard({ passport }: { passport: PassportState | null }) {
  return (
    <div className="state-card">
      <span className={`badge ${getStatusClass(passport?.status)}`}>{statusLabel(passport?.status)}</span>
      <h3>{passport?.productName ?? batchBase.productName}</h3>
      <DataRow label="BatchID" value={passport?.batchId ?? batchBase.batchId} />
      <DataRow label="Merkle Root" value={passport?.merkleRoot} />
      <DataRow label="IPFS CID" value={passport?.ipfsHash} />
      <DataRow label="Token NFT" value={passport?.tokenId ? `#${passport.tokenId}` : undefined} />
    </div>
  );
}

function HistoryList({ passport }: { passport: PassportState | null }) {
  if (!passport?.history.length) return <p className="empty">Chưa có sự kiện nào được ghi lên ledger.</p>;

  return (
    <div className="history-list">
      {passport.history.map((item) => (
        <div className="history-item" key={`${item.timestamp}-${item.action}`}>
          <span>{new Date(item.timestamp).toLocaleString("vi-VN")}</span>
          <strong>{item.action}</strong>
          <p>{item.note}</p>
          <code>{shortHash(item.ipfsHash)}</code>
        </div>
      ))}
    </div>
  );
}

function ResultCard({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <div className={`result-card ${ok ? "ok" : "bad"}`}>
      {ok ? <CheckCircle2 size={42} /> : <XCircle size={42} />}
      <div>
        <h3>{title}</h3>
        <p>{detail}</p>
      </div>
    </div>
  );
}
