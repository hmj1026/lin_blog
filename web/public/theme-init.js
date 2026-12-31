// 在頁面第一次繪製前決定深淺色；由 <head> 同步載入，讀取方式須與 theme-provider.tsx 一致。
(function () {
  var stored = null;
  try {
    stored = localStorage.getItem("lin-blog-theme");
  } catch (error) {
    console.warn("無法讀取深淺色設定，改為跟隨系統", error);
  }
  var dark = stored === "dark" || (stored !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.add(dark ? "dark" : "light");
})();
