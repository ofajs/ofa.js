/**
 * Google Analytics（GA4）统一入口。
 *
 * - 所有语言页面和根语言选择页共用这个文件；
 * - localhost / 127.0.0.1 / .local 不加载，避免污染线上统计；
 * - SCSR 站内路由切换时补发 page_view。
 */
(function () {
  var host = location.hostname;
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host.endsWith(".local")
  ) {
    return;
  }

  // 可在页面加载 analytics.js 之前设置 window.OFA_GA_ID 覆盖。
  var measurementId = window.OFA_GA_ID || "G-7L1TCCJZT6";
  var script = document.createElement("script");
  script.async = true;
  script.src =
    "https://www.googletagmanager.com/gtag/js?id=" + measurementId;
  document.head.appendChild(script);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", measurementId);

  document.addEventListener("router-change", function () {
    window.gtag("event", "page_view", {
      page_title: document.title,
      page_location: location.href,
      page_path: location.pathname + location.search,
    });
  });
})();
