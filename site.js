// Shared by index.html (EN) and de/index.html (DE).
var LANG = document.documentElement.lang === "de" ? "de" : "en";
var MSG = {
  en: {
    stamped: "Stamped! Stephansplatz is in your passport.",
    msgEmail: "Please enter a valid email address.",
    msgConsent: "Please tick the consent box.",
    msgOk: "Thank you! We'll let you know when sales start.",
    msgMail: "Your email app will open. Send the message to sign up.",
    msgErr: "Sorry, that didn't work. Please write to stampem@acreative.at."
  },
  de: {
    stamped: "Gestempelt! Der Stephansplatz ist in deinem Pass.",
    msgEmail: "Bitte gib eine gültige E-Mail-Adresse ein.",
    msgConsent: "Bitte bestätige die Einwilligung.",
    msgOk: "Danke! Wir melden uns, sobald der Verkauf startet.",
    msgMail: "Dein E-Mail-Programm öffnet sich. Sende die Nachricht ab, um dich anzumelden.",
    msgErr: "Das hat leider nicht geklappt. Schreib uns an stampem@acreative.at."
  }
};
var COUNTRIES = "AF AL DZ AD AO AR AM AU AT AZ BS BH BD BY BE BA BR BG CA CL CN CO HR CY CZ DK EG EE FI FR GE DE GR HK HU IS IN ID IR IQ IE IL IT JP JO KZ KE KR KW LV LB LI LT LU MY MT MX MD MC ME MA NL NZ NG MK NO PK PE PH PL PT QA RO RS SA SG SK SI ZA ES LK SE CH TW TH TN TR UA AE GB US UZ VN".split(" ");
var countrySel = document.getElementById("notify-country");
COUNTRIES.forEach(function (c) { var o = document.createElement("option"); o.value = c; countrySel.appendChild(o); });
var otherOpt = document.createElement("option"); otherOpt.value = "OTHER"; countrySel.appendChild(otherOpt);
function countryName(code, lang) {
  try { return new Intl.DisplayNames([lang], { type: "region" }).of(code); } catch (e) { return code; }
}
function fillCountries(lang) {
  var opts = Array.prototype.slice.call(countrySel.options, 1, -1);
  opts.forEach(function (o) { o.textContent = countryName(o.value, lang); });
  opts.sort(function (a, b) { return a.textContent.localeCompare(b.textContent, lang); });
  opts.forEach(function (o) { countrySel.insertBefore(o, otherOpt); });
  otherOpt.textContent = lang === "de" ? "Anderes Land" : "Other country";
}
fillCountries(LANG);

// Remember an explicit choice, so "/" stops sending German browsers to /de/.
document.querySelectorAll("[data-set-lang]").forEach(function (a) {
  a.addEventListener("click", function () {
    try { localStorage.setItem("lang", a.getAttribute("data-set-lang")); } catch (e) {}
  });
});

function msg(key) { return MSG[LANG][key]; }
var form = document.getElementById("notify-form");
var out = document.getElementById("form-msg");
form.addEventListener("submit", function (e) {
  e.preventDefault();
  var email = document.getElementById("notify-email");
  var consent = document.getElementById("notify-consent");
  if (!email.value || !email.checkValidity()) { out.textContent = msg("msgEmail"); email.focus(); return; }
  if (!consent.checked) { out.textContent = msg("msgConsent"); consent.focus(); return; }
  var endpoint = form.getAttribute("data-endpoint");
  var cc = countrySel.value;
  var country = cc === "OTHER" ? "Other" : (cc ? countryName(cc, "en") : "");
  if (!endpoint) {
    location.href = "mailto:stampem@acreative.at?subject=" + encodeURIComponent("Notify me: passport sales") +
      "&body=" + encodeURIComponent("Please notify me when Stamp'em passport sales start: " + email.value + (country ? "\nCountry: " + country : ""));
    out.textContent = msg("msgMail");
    return;
  }
  var data = new URLSearchParams();
  data.append(form.getAttribute("data-field-email"), email.value);
  if (country) data.append(form.getAttribute("data-field-country"), country);
  var btn = form.querySelector("button.submit");
  btn.disabled = true;
  // Google Forms sends no CORS headers, so the response can't be read; a network error is the only failure we can see.
  fetch(endpoint, { method: "POST", body: data, mode: "no-cors" })
    .then(function () { out.textContent = msg("msgOk"); form.reset(); })
    .catch(function () { out.textContent = msg("msgErr"); })
    .then(function () { btn.disabled = false; });
});

// Clickable passport pages: each click presses the stamp into its spot, at a slightly different angle.
(function () {
  var spread = document.getElementById("spread");
  if (!spread) return;
  var stamp = spread.querySelector(".stamp");
  var note = document.getElementById("stamp-msg");
  document.getElementById("stamp-btn").addEventListener("click", function () {
    stamp.style.setProperty("--tilt", (-9 + Math.random() * 12).toFixed(1) + "deg");
    stamp.hidden = false;
    spread.classList.add("stamped");
    stamp.classList.remove("press");
    void stamp.offsetWidth; // restart the animation
    stamp.classList.add("press");
    note.textContent = msg("stamped");
    // On phones the pages are stacked, so the stamp spot can be off screen.
    var box = stamp.parentNode.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) {
      var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      stamp.parentNode.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    }
  });
})();
