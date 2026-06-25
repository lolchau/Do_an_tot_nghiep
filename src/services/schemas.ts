/**
 * Standard Data Schemas for W3C Verifiable Credentials and GS1 EPCIS
 */

// Generate W3C Verifiable Credential for Thanh Ha Lychee OCOP
export function generateW3CVerifiableCredential(params: {
  batchId: string;
  plantingAreaCode: string;
  farmerDid: string;
  techDid: string;
  inspectorDid?: string;
  ipfsHash: string;
  harvestDate: string;
  ocopStars: number;
  inspectorSignature?: string;
}): any {
  return {
    "@context": [
      "https://www.w3.org/2018/credentials/v1",
      "https://w3id.org/security/suites/ed25519-2020/v1",
      "https://w3id.org/security/suites/jws-2020/v1"
    ],
    "id": `urn:uuid:${params.batchId}-cred`,
    "type": ["VerifiableCredential", "OcopLycheePassportCredential"],
    "issuer": params.inspectorDid || params.techDid,
    "issuanceDate": new Date().toISOString(),
    "credentialSubject": {
      "id": `urn:ocop:thanhha:batch:${params.batchId}`,
      "productName": "Vải thiều Thanh Hà",
      "ocopLevel": `${params.ocopStars} Sao`,
      "origin": "Huyện Thanh Hà, Tỉnh Hải Dương, Việt Nam",
      "plantingAreaCode": params.plantingAreaCode,
      "harvestDate": params.harvestDate,
      "farmerIdentity": params.farmerDid,
      "cooperativeVerification": params.techDid,
      "farmingDiaryCID": params.ipfsHash,
      "mrlsTestStatus": params.inspectorDid ? "PASSED (Đạt tiêu chuẩn xuất khẩu)" : "NOT_TESTED"
    },
    "proof": params.inspectorSignature ? {
      "type": "JsonWebSignature2020",
      "created": new Date().toISOString(),
      "proofPurpose": "assertionMethod",
      "verificationMethod": `${params.inspectorDid}#key-1`,
      "jws": params.inspectorSignature
    } : null
  };
}

// Generate GS1 EPCIS Event Document
export function generateGS1EPCISEvents(params: {
  batchId: string;
  plantingAreaCode: string;
  farmerDid: string;
  techDid: string;
  inspectorDid?: string;
  logs: any[];
  harvestDate: string;
  mintedTime: string;
  inspectedTime?: string;
}): any {
  const epc = `urn:epc:id:sgtin:89300000000.${params.batchId}`;
  
  const events = [];

  // 1. Planting Event (BizStep: active)
  events.push({
    "type": "ObjectEvent",
    "eventTime": new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 days ago
    "eventTimeZoneOffset": "+07:00",
    "epcList": [epc],
    "action": "OBSERVE",
    "bizStep": "urn:gs1:epcis:bizstep:active",
    "disposition": "urn:gs1:epcis:disp:in_progress",
    "readPoint": { "id": "geo:20.9167,106.4500" }, // Thanh Ha coordinates
    "bizLocation": { "id": `urn:gs1:epcis:cbv:loc:89300000000.farm-${params.plantingAreaCode}` },
    "extension": {
      "farmerDid": params.farmerDid,
      "plantingAreaCode": params.plantingAreaCode
    }
  });

  // 2. Fertilizer / Pesticide application events
  if (params.logs && params.logs.length > 0) {
    params.logs.forEach((log) => {
      events.push({
        "type": "ObjectEvent",
        "eventTime": new Date(log.date).toISOString(),
        "eventTimeZoneOffset": "+07:00",
        "epcList": [epc],
        "action": "OBSERVE",
        "bizStep": log.type === 'Fertilizer' ? "urn:gs1:epcis:bizstep:fertilizing" : "urn:gs1:epcis:bizstep:spraying",
        "disposition": "urn:gs1:epcis:disp:in_progress",
        "readPoint": { "id": "geo:20.9167,106.4500" },
        "extension": {
          "actionDetail": log.substance,
          "dosage": `${log.dosage} g/l`,
          "phiDays": log.phi || 0,
          "operator": params.farmerDid
        }
      });
    });
  }

  // 3. Harvesting Event
  events.push({
    "type": "ObjectEvent",
    "eventTime": new Date(params.harvestDate).toISOString(),
    "eventTimeZoneOffset": "+07:00",
    "epcList": [epc],
    "action": "ADD",
    "bizStep": "urn:gs1:epcis:bizstep:harvesting",
    "disposition": "urn:gs1:epcis:disp:in_progress",
    "readPoint": { "id": "geo:20.9167,106.4500" }
  });

  // 4. Minting / Packing Event
  events.push({
    "type": "ObjectEvent",
    "eventTime": params.mintedTime,
    "eventTimeZoneOffset": "+07:00",
    "epcList": [epc],
    "action": "ADD",
    "bizStep": "urn:gs1:epcis:bizstep:packing",
    "disposition": "urn:gs1:epcis:disp:sellable_accessible",
    "extension": {
      "blockchainPassportMint": true,
      "authorizedOfficer": params.techDid
    }
  });

  // 5. Inspecting Event (if exists)
  if (params.inspectorDid) {
    events.push({
      "type": "ObjectEvent",
      "eventTime": params.inspectedTime || new Date().toISOString(),
      "eventTimeZoneOffset": "+07:00",
      "epcList": [epc],
      "action": "OBSERVE",
      "bizStep": "urn:gs1:epcis:bizstep:inspecting",
      "disposition": "urn:gs1:epcis:disp:verified",
      "extension": {
        "inspectorDid": params.inspectorDid,
        "ocopStatus": "OCOP Certified"
      }
    });
  }

  return {
    "@context": "https://ref.gs1.org/standards/epcis/2.0.0/epcis-context.jsonld",
    "type": "EPCISDocument",
    "schemaVersion": "2.0",
    "creationDate": new Date().toISOString(),
    "epcisBody": {
      "eventList": events
    }
  };
}
