export { assertPptx, classifyPptx, isPptx, type PptxContainerKind } from "./detect";
export { PptxRenderError, type PptxRenderErrorCode } from "./errors";
export {
  PPTX_SLIDE_CLASS,
  renderPptx,
  type PptxRenderResult,
  type PptxSlide,
} from "./renderPptx.browser";
export { slideSizePt } from "./slideSize";
