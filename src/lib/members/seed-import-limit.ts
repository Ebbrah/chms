import { isSingleParishDeployment } from "@/lib/deployment";

/** Excel seed upload cap. The single-parish install holds the full congregation list. */
export function maxSeedImportRows(): number {
  return isSingleParishDeployment() ? 7000 : 1000;
}
