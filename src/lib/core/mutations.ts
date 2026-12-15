/**
 * The model changes of the viewer, as pure functions `(model, …) => model`. The viewer's undo
 * history records exactly these; the core leaves history to the caller.
 */
export {
  addAnnotations,
  addAttachment,
  addReply,
  addWidget,
  bringToFront,
  clearComments,
  deleteAnnotations,
  deletePages,
  deleteWidgets,
  insertPages,
  movePages,
  removeAttachment,
  removeBookmark,
  renameBookmark,
  rotatePages,
  setFormValue,
  setLayerVisibility,
  setStatus,
  toggleBookmark,
  updateAnnotation,
  updateWidget,
  type InsertedContent,
} from "../model/mutations";
export {
  addRadioGroup,
  addRadioOption,
  addWithCaption,
  alignWidgets,
  moveWidgets,
  renameExportValue,
  resizeWidget,
  setCaption,
  setFontSize,
  type FieldAlignment,
} from "../model/formDesign";
export { resizeAnnotation, translateAnnotation } from "../annotations/ops";
