// Viewing the intro or using an account retires the guest offer in this browser.
const key = "chesson:account-stories-seen";
let dismissed = false;

export function shouldSkipAccountStories() {
  if (dismissed) return true;
  try {
    return !!localStorage.getItem(key);
  } catch {
    return false;
  }
}

export function dismissAccountStories() {
  if (dismissed) return;
  dismissed = true;
  try {
    localStorage.setItem(key, "1");
  } catch {
    // The in-memory flag still covers the current visit.
  }
}
