import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_PRODUCT_NOT_FOUND = 101;
const ERR_INVALID_STAGE_NAME = 102;
const ERR_INVALID_LOCATION = 103;
const ERR_INVALID_DETAILS = 104;
const ERR_STAGE_ALREADY_EXISTS = 105;
const ERR_MAX_STAGES_EXCEEDED = 108;
const ERR_INVALID_STATUS = 109;
const ERR_INVALID_PARTY = 110;
const ERR_INVALID_STAGE_ID = 107;

interface Stage {
  stageName: string;
  responsibleParty: string;
  location: string;
  timestamp: number;
  details: string;
  status: string;
}

interface StageUpdate {
  updateStageName: string;
  updateLocation: string;
  updateDetails: string;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class SupplyChainTrackerMock {
  state: {
    stageCounter: number;
    maxStages: number;
    authorityContract: string | null;
    productJourney: Map<string, Stage>;
    productStageCount: Map<string, number>;
    stageUpdates: Map<string, StageUpdate>;
  } = {
    stageCounter: 0,
    maxStages: 10000,
    authorityContract: null,
    productJourney: new Map(),
    productStageCount: new Map(),
    stageUpdates: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  authorities: Set<string> = new Set(["ST1TEST"]);
  productRegistry: Map<string, { exists: boolean }> = new Map();

  reset() {
    this.state = {
      stageCounter: 0,
      maxStages: 10000,
      authorityContract: null,
      productJourney: new Map(),
      productStageCount: new Map(),
      stageUpdates: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.authorities = new Set(["ST1TEST"]);
    this.productRegistry.clear();
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") return { ok: false, value: false };
    if (this.state.authorityContract !== null) return { ok: false, value: false };
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMaxStages(newMax: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newMax <= 0) return { ok: false, value: false };
    this.state.maxStages = newMax;
    return { ok: true, value: true };
  }

  addProduct(productId: string) {
    this.productRegistry.set(productId, { exists: true });
  }

  addStage(productId: string, stageName: string, location: string, details: string, status: string): Result<number> {
    if (!this.productRegistry.has(productId)) return { ok: false, value: ERR_PRODUCT_NOT_FOUND };
    if (!stageName || stageName.length > 100) return { ok: false, value: ERR_INVALID_STAGE_NAME };
    if (!location || location.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };
    if (details.length > 500) return { ok: false, value: ERR_INVALID_DETAILS };
    if (!["pending", "completed", "verified"].includes(status)) return { ok: false, value: ERR_INVALID_STATUS };
    if (!this.authorities.has(this.caller)) return { ok: false, value: ERR_INVALID_PARTY };
    const stageCount = this.state.productStageCount.get(productId) || 0;
    if (stageCount >= this.state.maxStages) return { ok: false, value: ERR_MAX_STAGES_EXCEEDED };
    const key = `${productId}:${stageCount}`;
    if (this.state.productJourney.has(key)) return { ok: false, value: ERR_STAGE_ALREADY_EXISTS };
    this.state.productJourney.set(key, {
      stageName,
      responsibleParty: this.caller,
      location,
      timestamp: this.blockHeight,
      details,
      status,
    });
    this.state.productStageCount.set(productId, stageCount + 1);
    this.state.stageCounter++;
    return { ok: true, value: stageCount };
  }

  updateStage(productId: string, stageId: number, newStageName: string, newLocation: string, newDetails: string, newStatus: string): Result<boolean> {
    const key = `${productId}:${stageId}`;
    const stage = this.state.productJourney.get(key);
    if (!stage) return { ok: false, value: ERR_INVALID_STAGE_ID };
    if (stage.responsibleParty !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!newStageName || newStageName.length > 100) return { ok: false, value: ERR_INVALID_STAGE_NAME };
    if (!newLocation || newLocation.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };
    if (newDetails.length > 500) return { ok: false, value: ERR_INVALID_DETAILS };
    if (!["pending", "completed", "verified"].includes(newStatus)) return { ok: false, value: ERR_INVALID_STATUS };
    this.state.productJourney.set(key, {
      stageName: newStageName,
      responsibleParty: stage.responsibleParty,
      location: newLocation,
      timestamp: this.blockHeight,
      details: newDetails,
      status: newStatus,
    });
    this.state.stageUpdates.set(key, {
      updateStageName: newStageName,
      updateLocation: newLocation,
      updateDetails: newDetails,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  getStageDetails(productId: string, stageId: number): Stage | null {
    return this.state.productJourney.get(`${productId}:${stageId}`) || null;
  }

  getStageCount(productId: string): Result<number> {
    return { ok: true, value: this.state.productStageCount.get(productId) || 0 };
  }
}

describe("SupplyChainTracker", () => {
  let contract: SupplyChainTrackerMock;

  beforeEach(() => {
    contract = new SupplyChainTrackerMock();
    contract.reset();
  });

  it("adds stage successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    const result = contract.addStage("product1", "Harvest", "FarmA", "Organic coffee beans", "completed");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const stage = contract.getStageDetails("product1", 0);
    expect(stage?.stageName).toBe("Harvest");
    expect(stage?.location).toBe("FarmA");
    expect(stage?.details).toBe("Organic coffee beans");
    expect(stage?.status).toBe("completed");
    expect(stage?.responsibleParty).toBe("ST1TEST");
    expect(stage?.timestamp).toBe(0);
    expect(contract.getStageCount("product1").value).toBe(1);
  });

  it("rejects stage for non-existent product", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.addStage("product1", "Harvest", "FarmA", "Organic coffee beans", "completed");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PRODUCT_NOT_FOUND);
  });

  it("rejects invalid stage name", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    const result = contract.addStage("product1", "", "FarmA", "Organic coffee beans", "completed");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STAGE_NAME);
  });

  it("rejects invalid location", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    const result = contract.addStage("product1", "Harvest", "", "Organic coffee beans", "completed");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects invalid status", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    const result = contract.addStage("product1", "Harvest", "FarmA", "Organic coffee beans", "invalid");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATUS);
  });

  it("rejects unauthorized party", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    contract.authorities.clear();
    contract.caller = "ST3FAKE";
    const result = contract.addStage("product1", "Harvest", "FarmA", "Organic coffee beans", "completed");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PARTY);
  });

  it("updates stage successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    contract.addStage("product1", "Harvest", "FarmA", "Organic coffee beans", "completed");
    const result = contract.updateStage("product1", 0, "Processing", "FactoryB", "Roasted beans", "verified");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const stage = contract.getStageDetails("product1", 0);
    expect(stage?.stageName).toBe("Processing");
    expect(stage?.location).toBe("FactoryB");
    expect(stage?.details).toBe("Roasted beans");
    expect(stage?.status).toBe("verified");
    const update = contract.state.stageUpdates.get("product1:0");
    expect(update?.updateStageName).toBe("Processing");
    expect(update?.updateLocation).toBe("FactoryB");
    expect(update?.updateDetails).toBe("Roasted beans");
    expect(update?.updater).toBe("ST1TEST");
  });

  it("rejects update for non-existent stage", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    const result = contract.updateStage("product1", 0, "Processing", "FactoryB", "Roasted beans", "verified");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STAGE_ID);
  });

  it("rejects update by non-responsible party", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addProduct("product1");
    contract.addStage("product1", "Harvest", "FarmA", "Organic coffee beans", "completed");
    contract.caller = "ST3FAKE";
    const result = contract.updateStage("product1", 0, "Processing", "FactoryB", "Roasted beans", "verified");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("sets max stages successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setMaxStages(5000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.maxStages).toBe(5000);
  });

  it("rejects max stages change without authority", () => {
    const result = contract.setMaxStages(5000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("parses stage parameters with Clarity types", () => {
    const stageName = stringAsciiCV("Harvest");
    const stageId = uintCV(0);
    expect(stageName.value).toBe("Harvest");
    expect(stageId.value).toEqual(BigInt(0));
  });
});