// Page theme (dark/light). Pages with the live viewer (#viewer) also pass it on to the embedded app.
(() => {
  const root = document.documentElement;
  const frame = document.getElementById("viewer");
  const full = document.getElementById("full");
  let saved = null;
  try {
    saved = localStorage.getItem("theme");
  } catch {} // storage is optional (private windows)

  function apply(theme) {
    root.dataset.theme = theme;
    if (!frame) return;
    const url = "./app/?design=modern&theme=" + theme;
    frame.src = url;
    if (full) full.href = url;
  }

  document.getElementById("theme").addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem("theme", next);
    } catch {}
    apply(next);
  });
  apply(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
})();
