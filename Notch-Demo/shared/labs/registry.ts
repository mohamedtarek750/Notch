import { activationGradientLab } from "./activation-gradient";
import { functionDerivativeLab } from "./function-derivative";
import { LAB_IDS, type Lab, type LabId } from "./index";

export const LABS: Record<LabId, Lab> = {
  "function-derivative": functionDerivativeLab,
  "activation-gradient": activationGradientLab,
};
export const isLabId = (value: unknown): value is LabId => typeof value === "string" && (LAB_IDS as readonly string[]).includes(value);
export * from "./index";
