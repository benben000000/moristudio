/* =========================================================
   MORI STUDIO — connection settings
   Fill in the endpoint after you deploy the Apps Script
   (see apps-script/SETUP.md). Leave it empty to preview
   the booking desk on this device only.

   The admin key is NOT kept here. studio-admin.html asks for
   it once, swaps it for a short-lived session token, and keeps
   only that token for the browser tab.
   ========================================================= */

window.MORI_CONFIG = {
  // Google Apps Script Web App URL, ending in /exec
  endpoint: "https://script.google.com/macros/s/AKfycbz1babmnYIB7DDfIwXILm-GI3VxQ4J_VHsmSxL86GhxeoCAbz6gfWEXmb6NByyV1NLL/exec",

  // The slots a visitor can book. Keep them the same as Code.gs.
  slots: ["09:00", "11:00", "13:00", "15:00", "17:00", "19:00"],

  // Slot length in hours, shown on the website only.
  sessionHours: 2,

  // Weekdays the studio is closed. 0 = Sunday, 1 = Monday, ...
  closedWeekdays: [],

  // How many days the picker shows at once.
  dayWindow: 21,

  // How far ahead a visitor can book. Keep it the same as HORIZON_DAYS in Code.gs.
  horizonDays: 180
};
