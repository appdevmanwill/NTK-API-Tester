"use strict";
const scenarios = {
  working: ["Connection works", "The provider accepted the key. In the private tester, open Models to see what was found."],
  rejected: ["Key rejected", "Copy a current key from your provider. Check for extra spaces and try again in the private tester."],
  limited: ["Too many requests", "Wait until your provider's rate limit resets before trying again."],
};
const scenario = document.getElementById("scenario");
const result = document.getElementById("result");
document.getElementById("run").addEventListener("click", () => {
  const [title, message] = scenarios[scenario.value];
  result.hidden = false;
  document.getElementById("result-title").textContent = title;
  document.getElementById("result-text").textContent = message;
});
scenario.addEventListener("change", () => { result.hidden = true; });