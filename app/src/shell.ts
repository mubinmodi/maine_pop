// The page shell around the map: the collapsible sidebar (a bottom sheet on small screens),
// the right-hand panel's room on the map, focus return when a surface closes, and Escape
// closing only the topmost surface. It never touches the map's data or camera; the map
// keeps its size in step through its own ResizeObserver.

const SIDEBAR_W = 312, PANEL_W = 380, MIN_MAP = 480;
const MOBILE = "(max-width: 900px)";
const PREF = "mainepop.sidebar";

export type Surface = { el: HTMLElement; open: () => boolean; dismiss: () => void };

const readPref = () => { try { return localStorage.getItem(PREF) !== "closed"; } catch { return true; } };
const writePref = (open: boolean) => { try { localStorage.setItem(PREF, open ? "open" : "closed"); } catch { /* private mode */ } };

export function initShell(o: { controls: HTMLElement; panel: HTMLElement; mapEl: HTMLElement; surfaces: Surface[] }) {
  const body = document.body;
  const mq = window.matchMedia(MOBILE);
  const openers = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-sidebar-open]"));
  const closer = document.getElementById("sidebar-close") as HTMLButtonElement | null;
  let pref = readPref();                    // the person's own choice on wide screens
  let open = mq.matches ? false : pref;     // small screens open straight onto the map
  let auto = false;                         // closed for the panel, not by the person

  const apply = () => {
    body.classList.toggle("sidebar-closed", !open);
    // On a phone, an open controls sheet sets the detail sheet aside (one sheet at a time).
    body.classList.toggle("panel-aside", mq.matches && open && !o.panel.hidden);
    o.controls.toggleAttribute("inert", !open);
    for (const b of openers) b.setAttribute("aria-expanded", String(open));
    closer?.setAttribute("aria-expanded", String(open));
  };
  const set = (next: boolean, byPerson: boolean) => {
    open = next;
    if (byPerson) { auto = false; if (!mq.matches) { pref = next; writePref(next); } }
    apply();
  };
  /** Wide enough for the sidebar, the panel and at least MIN_MAP of map? */
  const roomForBoth = () => window.innerWidth - SIDEBAR_W - PANEL_W >= MIN_MAP;

  for (const b of openers) b.addEventListener("click", () => {
    set(true, true);
    const focus = b.dataset.sidebarOpen === "search" ? document.getElementById("q") : o.controls.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    focus?.focus();
  });
  closer?.addEventListener("click", () => { set(false, true); openers.find((b) => b.offsetParent)?.focus(); });

  // When the panel opens: make room for it, and remember what had focus to return to it.
  const triggers = new Map<HTMLElement, HTMLElement | null>();
  const watch = (el: HTMLElement, onChange?: (shown: boolean) => void) => {
    let shown = !el.hidden;
    new MutationObserver(() => {
      if (shown === !el.hidden) return;
      shown = !el.hidden;
      if (shown) {
        const a = document.activeElement as HTMLElement | null;
        triggers.set(el, a && a !== document.body && !el.contains(a) ? a : null);
      } else {
        const a = document.activeElement;
        if (!a || a === document.body || el.contains(a)) {
          const t = triggers.get(el);
          (t && t.isConnected && t.offsetParent ? t : o.mapEl).focus({ preventScroll: true });
        }
      }
      onChange?.(shown);
    }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  };
  watch(o.panel, (shown) => {
    if (shown && open && (mq.matches || !roomForBoth())) { set(false, false); auto = true; }
    else if (!shown && auto) { auto = false; set(mq.matches ? false : pref, false); }
    else apply();
  });
  for (const s of o.surfaces) if (s.el !== o.panel) watch(s.el);

  mq.addEventListener("change", () => { auto = false; set(mq.matches ? false : pref, false); });
  window.addEventListener("resize", () => {
    if (!mq.matches && !o.panel.hidden && open && !roomForBoth()) { set(false, false); auto = true; }
  });

  // Escape: the topmost open surface only (search results handle their own Escape first).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const top = o.surfaces.find((s) => s.open());
    if (top) { e.preventDefault(); top.dismiss(); return; }
    if (mq.matches && open) { e.preventDefault(); set(false, true); openers.find((b) => b.offsetParent)?.focus(); }
  });

  apply();
  return {
    get open() { return open; },
    get mobile() { return mq.matches; },
    /** Close the controls sheet on a phone (after a search pick, say) so the map shows. */
    closeSheet() { if (mq.matches && open) set(false, true); },
  };
}
