# Documentation

| I want to…                                     | Read                                                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| See what the viewer does and try it            | [README](../README.md), [live demo](https://ninoxdb.github.io/ninox-document-viewer/demo.html)                                |
| Embed the viewer in my product                 | [Integrator guide](guides/integrator-guide.md): install, props, handle API, saving, host callbacks, security, troubleshooting |
| Know what users of the viewer can do           | [User guide](guides/user-guide.md): opening, annotating, comments, forms, signatures, export, shortcuts, privacy              |
| Make thumbnails on a server                    | [Integrator guide, thumbnails](guides/integrator-guide.md#thumbnails-in-nodejs)                                               |
| Understand why something works the way it does | [Architecture decision records](adr/)                                                                                         |
| Contribute a change                            | [CONTRIBUTING.md](../CONTRIBUTING.md), [README, development](../README.md#development)                                        |
| Add a UI language                              | [README, adding a UI language](../README.md#adding-a-ui-language), [ADR 0014](adr/0014-ui-languages.md)                       |
| Release a version                              | [Releasing](release/RELEASING.md)                                                                                             |
| Report a security problem                      | [SECURITY.md](../SECURITY.md)                                                                                                 |
| See what changed                               | [CHANGELOG.md](../CHANGELOG.md)                                                                                               |

## Architecture decision records

| ADR                                                 | Topic                                                   |
| --------------------------------------------------- | ------------------------------------------------------- |
| [0001](adr/0001-pdf-rendering-and-editing-stack.md) | PDF rendering and editing stack (pdf.js, pdf-lib)       |
| [0002](adr/0002-document-model-and-undo.md)         | Document model and undo                                 |
| [0003](adr/0003-docx-client-side.md)                | Word documents in the browser                           |
| [0004](adr/0004-platform-adapters-and-storage.md)   | Platform adapters and storage; signatures on the server |
| [0005](adr/0005-xfdf-compatibility.md)              | XFDF compatibility                                      |
| [0006](adr/0006-test-coverage-scope.md)             | Test coverage scope                                     |
| [0007](adr/0007-pdfa-export.md)                     | PDF/A export                                            |
| [0008](adr/0008-text-files-and-markdown.md)         | Text files and Markdown                                 |
| [0009](adr/0009-codemirror-editor.md)               | CodeMirror editor                                       |
| [0010](adr/0010-pptx-client-side.md)                | PowerPoint in the browser                               |
| [0011](adr/0011-xlsx-client-side.md)                | Excel in the browser                                    |
| [0012](adr/0012-pdf-optional-content.md)            | PDF layers                                              |
| [0013](adr/0013-dxf-client-side-no-dwg.md)          | DXF in the browser, no DWG                              |
| [0014](adr/0014-ui-languages.md)                    | UI languages                                            |
| [0015](adr/0015-optional-title-bar.md)              | Optional title bar                                      |
| [0016](adr/0016-document-versioning-host-api.md)    | Document versioning host API                            |
| [0017](adr/0017-html-preview-sandbox.md)            | HTML preview in a sandboxed frame                       |
