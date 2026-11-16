// Asset imports (`import url from "file?url"`), resolved to a URL by Vite and by the host's bundler.
// Declared here so the library's types do not depend on `vite/client`.
declare module "*?url" {
  const url: string;
  export default url;
}
