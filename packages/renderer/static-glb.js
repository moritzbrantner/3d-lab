// Public immutable descriptor API. The imported-item loader also uses the internal
// decoder, but retains GPU resources that these descriptors cannot represent.
export {
  StaticGlbContractError,
  adaptStaticGlb,
  staticGlbSceneNodes,
  staticGlbInstanceBatches,
} from "./static-glb-adapter.js"
