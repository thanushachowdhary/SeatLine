// Remembers that sign-in was started, so the public home page can forward the person
// to the events once a social sign-in or an email confirmation link returns there.
const FLAG = "seatline:continue-to-events";

export function rememberSignInStarted() {
  window.localStorage.setItem(FLAG, "1");
}

export function takeSignInStarted(): boolean {
  const started = window.localStorage.getItem(FLAG) === "1";
  window.localStorage.removeItem(FLAG);
  return started;
}
