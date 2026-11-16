/**
 * Builds small synthetic PDFs with low-level annotation dictionaries, so tests can
 * run pdf.js on every annotation type the importer supports.
 */
import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString, type PDFObject } from "@cantoo/pdf-lib";

/** Mirrors pdf-lib's `LiteralObject`, which the package does not export. */
type Literal = Entries | Literal[] | string | number | boolean | null | undefined | PDFObject;
interface Entries {
  [name: string]: Literal;
}

/** pdf.js id of an indirect object (`"12R"`, `"12R3"`). */
export function pdfJsId(ref: PDFRef): string {
  return ref.generationNumber === 0
    ? `${ref.objectNumber}R`
    : `${ref.objectNumber}R${ref.generationNumber}`;
}

function markup(subtype: string, rect: number[], extra: Entries = {}): Entries {
  return {
    Type: "Annot",
    Subtype: subtype,
    Rect: rect,
    C: [1, 0, 0],
    T: PDFString.of("Test User"),
    Contents: PDFString.of(`${subtype} contents`),
    NM: PDFString.of(`nm-${subtype.toLowerCase()}`),
    Subj: PDFString.of(`Subject ${subtype}`),
    M: PDFString.of("D:20260102030405+01'00'"),
    CreationDate: PDFString.of("D:20260101000000Z"),
    F: 4,
    ...extra,
  };
}

/** Refs of the annotations in {@link buildAnnotatedPdf}, keyed by role. */
export interface AnnotatedPdf {
  bytes: Uint8Array;
  ids: Record<string, string>;
}

/**
 * One page (600×800) with every supported annotation type plus a reply, a review
 * state, a popup, a stamp, a caret and a link. One square uses generation 3.
 */
export async function buildAnnotatedPdf(): Promise<AnnotatedPdf> {
  const document = await PDFDocument.create();
  const page = document.addPage([600, 800]);
  const { context } = document;
  const refs: PDFRef[] = [];
  const ids: Record<string, string> = {};
  const add = (role: string, entries: Entries, ref?: PDFRef): PDFRef => {
    const dict = context.obj(entries);
    const target = ref ?? context.register(dict);
    if (ref) context.assign(ref, dict);
    refs.push(target);
    ids[role] = pdfJsId(target);
    return target;
  };

  add(
    "highlight",
    markup("Highlight", [10, 700, 110, 720], {
      QuadPoints: [10, 720, 110, 720, 10, 700, 110, 700],
      CA: 0.5,
    }),
  );
  add(
    "underline",
    markup("Underline", [10, 10, 110, 30], { QuadPoints: [10, 10, 110, 10, 10, 30, 110, 30] }),
  );
  add(
    "strikeout",
    markup("StrikeOut", [10, 40, 110, 60], { QuadPoints: [10, 60, 110, 60, 10, 40, 110, 40] }),
  );
  add(
    "squiggly",
    markup("Squiggly", [10, 70, 110, 90], { QuadPoints: [110, 90, 10, 90, 110, 70, 10, 70] }),
  );
  add(
    "circle",
    markup("Circle", [200, 10, 300, 60], {
      IC: [0, 1, 0],
      BS: { W: 4, S: "D", D: [5, 2] },
      F: 4 | 128,
    }),
  );
  add(
    "polygon",
    markup("Polygon", [200, 100, 300, 200], {
      Vertices: [200, 100, 300, 100, 250, 200],
      IC: [0, 0, 1],
    }),
  );
  add(
    "polyline",
    markup("PolyLine", [200, 300, 300, 400], { Vertices: [200, 300, 250, 400, 300, 300] }),
  );
  add(
    "line",
    markup("Line", [10, 300, 100, 400], {
      L: [10, 300, 100, 400],
      LE: ["Circle", "OpenArrow"],
      BS: { W: 3 },
    }),
  );
  const note = add("note", markup("Text", [400, 700, 420, 720], { Name: "Help" }));
  const reply = add(
    "reply",
    markup("Text", [400, 700, 420, 720], {
      IRT: note,
      Contents: PDFString.of("First reply"),
      NM: PDFString.of("nm-reply"),
    }),
  );
  add(
    "replyToReply",
    markup("Text", [400, 700, 420, 720], {
      IRT: reply,
      Contents: PDFString.of("Nested reply"),
      NM: PDFString.of("nm-reply-2"),
    }),
  );
  add(
    "state",
    markup("Text", [400, 700, 420, 720], {
      IRT: note,
      StateModel: PDFString.of("Review"),
      State: PDFString.of("Accepted"),
      NM: PDFString.of("nm-state"),
    }),
  );
  add(
    "marked",
    markup("Text", [400, 700, 420, 720], {
      IRT: note,
      StateModel: PDFString.of("Marked"),
      State: PDFString.of("Marked"),
      NM: PDFString.of("nm-marked"),
    }),
  );
  add(
    "freetext",
    markup("FreeText", [10, 500, 200, 550], {
      DA: PDFString.of("/Cour 14 Tf 0 0 1 rg 1 0 0 RG"),
      Q: 1,
      DS: PDFString.of("font: Courier 14pt; font-weight: bold; text-align:center; color:#0000FF"),
    }),
  );
  add("stamp", markup("Stamp", [300, 500, 400, 550], { Name: "Approved" }));
  add("caret", markup("Caret", [300, 600, 310, 610]));
  const ink = add(
    "ink",
    markup("Ink", [10, 600, 100, 700], {
      InkList: [
        [10, 600, 50, 650],
        [60, 610, 100, 700],
      ],
      BS: { W: 2 },
      CA: 0.75,
    }),
  );
  const popup = add("popup", {
    Type: "Annot",
    Subtype: "Popup",
    Rect: [450, 600, 550, 700],
    Parent: ink,
  });
  context.lookup(ink, PDFDict).set(PDFName.of("Popup"), popup);
  add("link", {
    Type: "Annot",
    Subtype: "Link",
    Rect: [10, 750, 100, 770],
    A: { S: "URI", URI: PDFString.of("https://example.com") },
  });
  add(
    "square",
    markup("Square", [300, 300, 400, 350], { NM: PDFString.of("nm-gen3") }),
    PDFRef.of(context.largestObjectNumber + 1, 3),
  );

  page.node.set(PDFName.of("Annots"), context.obj(refs));
  return { bytes: await document.save(), ids };
}

/** Refs and field names of {@link buildFormPdf}. */
export interface FormPdf {
  bytes: Uint8Array;
  ids: Record<string, string>;
}

/**
 * One page with a text field (nested name, max length, required, centred), a
 * read-only multiline field, a checked checkbox, a radio group with "B" selected,
 * an editable combo box, a multi-select list box, a push button and a signature field.
 *
 * @param password - When set, the file is encrypted with this user password.
 */
export async function buildFormPdf(password?: string): Promise<FormPdf> {
  const document = await PDFDocument.create();
  const page = document.addPage([600, 800]);
  const form = document.getForm();
  const ids: Record<string, string> = {};

  const name = form.createTextField("person.name");
  name.setText("Jane Example");
  name.setMaxLength(20);
  name.enableRequired();
  name.setAlignment(1);
  name.addToPage(page, { x: 10, y: 700, width: 200, height: 20 });
  const notes = form.createTextField("notes");
  notes.enableMultiline();
  notes.setText("first\nsecond");
  notes.enableReadOnly();
  notes.addToPage(page, { x: 10, y: 600, width: 200, height: 60 });
  const agree = form.createCheckBox("agree");
  agree.addToPage(page, { x: 10, y: 550, width: 15, height: 15 });
  agree.check();
  const optOut = form.createCheckBox("optOut");
  optOut.addToPage(page, { x: 40, y: 550, width: 15, height: 15 });
  const choice = form.createRadioGroup("choice");
  choice.addOptionToPage("A", page, { x: 10, y: 500, width: 15, height: 15 });
  choice.addOptionToPage("B", page, { x: 40, y: 500, width: 15, height: 15 });
  choice.select("B");
  const country = form.createDropdown("country");
  country.addOptions(["DE", "AT", "CH"]);
  country.enableEditing();
  country.select("AT");
  country.addToPage(page, { x: 10, y: 450, width: 100, height: 20 });
  const languages = form.createOptionList("languages");
  languages.addOptions(["en", "de", "fr"]);
  languages.enableMultiselect();
  languages.select(["en", "fr"]);
  languages.addToPage(page, { x: 10, y: 350, width: 100, height: 60 });
  const button = form.createButton("submit");
  button.addToPage("Go", page, { x: 200, y: 350, width: 50, height: 20 });

  const signature = document.context.register(
    document.context.obj({
      Type: "Annot",
      Subtype: "Widget",
      FT: "Sig",
      T: PDFString.of("signature"),
      Rect: [300, 100, 500, 150],
      F: 4,
      P: page.ref,
    }),
  );
  page.node.addAnnot(signature);
  form.acroForm.addField(signature);
  ids.signature = pdfJsId(signature);

  for (const field of form.getFields()) {
    for (const widget of field.acroField.getWidgets()) {
      const ref = document.context.getObjectRef(widget.dict);
      if (ref) ids[`${field.getName()}#${Object.keys(ids).length}`] = pdfJsId(ref);
    }
  }
  if (password) {
    document.encrypt({ userPassword: password, ownerPassword: `${password}-owner` });
  }
  return { bytes: await document.save(), ids };
}
