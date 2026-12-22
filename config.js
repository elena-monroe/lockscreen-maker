// Settings for the hosted version. Edit this file on GitHub after setup.
window.LSM_CONFIG = {
  // Your Cloudflare Worker's address, e.g. "https://lockscreen.yourname.workers.dev".
  // Leave empty when running on your Mac with server.py.
  apiBase: "https://lockscreen.elena-monroe47.workers.dev",

  // Branding, from the Elena Monroe brand guide.
  brand: {
    name: "Elena Monroe Photography", // used as the logo's label, and shown if there's no logo
    accent: "",                       // leave empty to use the brand palette in index.html
    logo: "logo.svg",                 // the wordmark, drawn in Midnight (Ivory in dark mode)
  },
};
