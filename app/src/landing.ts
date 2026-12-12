// The landing page's list of study areas, on a server holding every area (`synthpop serve --all`).
// On a one-area server the list stays hidden and "Explore map" opens that area.
import { getAreas } from "./api";

getAreas().then((areas) => {
  const section = document.getElementById("areas");
  if (!areas || !section) return;
  const link = (a: { id: string; short_name: string }) =>
    `<li><a href="/map/?area=${encodeURIComponent(a.id)}">${a.short_name.replace(/[&<>"]/g, "")}</a></li>`;
  const places = areas.filter((a) => a.level !== "county"), counties = areas.filter((a) => a.level === "county");
  section.querySelector(".area-list")!.innerHTML =
    (places.length ? `<h3>Cities</h3><ul>${places.map(link).join("")}</ul>` : "") +
    (counties.length ? `<h3>Counties</h3><ul>${counties.map(link).join("")}</ul>` : "");
  section.hidden = false;
}).catch(() => { /* no list: the page still works */ });
