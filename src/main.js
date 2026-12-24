import "./styles.css";
import { createLightbox } from "./lightbox.js";
import { hasCoordinates, pointInPolygon, readCoordinates } from "./geo.js";
import { mapLegendHtml, renderMap } from "./map.js";
import {
  getReaction,
  isFavorite,
  isPassed,
  migrateLegacyFavorites,
  nextReaction,
  rememberReactions,
  saveReaction,
} from "./reactions.js";
import { createScoutMap } from "./scout-map.js";

const app = document.getElementById("app");
const lightbox = createLightbox();
let mapInstance = null;
let scoutMap = null;
let data = { title: "Greece House Scout", properties: [], landmarks: {} };
let mapBoundary = null;
let mapSelectedSlug = null;
let mapDrawMode = false;
let mapMobileView = "map";

const FACT_ROWS = [
  ["Wind Spot", "windSpot"],
  ["Village Walk", "villageWalk"],
  ["Airport", "airport"],
  ["Orientation", "orientation"],
  ["Architecture", "architecture"],
  ["Caveats", "caveats"],
  ["Verify with Broker", "verifyWithBroker"],
];

const HEART_ICON = `
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 20.2 4.8 13.4a4.6 4.6 0 0 1 6.5-6.5L12 7.6l.7-.7a4.6 4.6 0 0 1 6.5 6.5L12 20.2Z"/>
  </svg>
`;

const THUMB_ICON = `
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8.2 10.4v8.1H5.6A1.6 1.6 0 0 1 4 16.9v-4.9a1.6 1.6 0 0 1 1.6-1.6h2.6Zm0 0 2.3-5.1A2 2 0 0 1 12.3 4h.3a1.8 1.8 0 0 1 1.8 2.1L13.8 10h4.1a2 2 0 0 1 2 2.4l-1 5.2A2.4 2.4 0 0 1 16.5 20H8.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  </svg>
`;

const CHEVRON_ICON = `
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
`;

const BOT_ICONS = {
  compass: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m14.8 9.2-1.5 4.1-4.1 1.5 1.5-4.1 4.1-1.5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  arch: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V11.2C5 7.4 8.1 4.5 12 4.5s7 2.9 7 6.7V19" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.2 19v-5.2c0-1.6 1.2-2.8 2.8-2.8s2.8 1.2 2.8 2.8V19" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`,
};

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function propertyBySlug(slug) {
  return data.properties.find((property) => property.slug === slug);
}

function destroyMap() {
  if (mapInstance) {
    mapInstance.remove();
    mapInstance = null;
  }
  if (scoutMap) {
    scoutMap.destroy();
    scoutMap = null;
  }
}

function navigate(path) {
  history.pushState({}, "", path);
  render();
  window.scrollTo(0, 0);
}

function header(active = "shortlist") {
  return `
    <header class="site-header">
      <a class="site-title" href="/" data-link>${escapeHtml(data.title)}</a>
      <nav class="site-nav" aria-label="Primary">
        <a href="/" data-link class="${active === "shortlist" ? "is-active" : ""}"${active === "shortlist" ? ' aria-current="page"' : ""}>Shortlist</a>
        <a href="/map" data-link class="${active === "map" ? "is-active" : ""}"${active === "map" ? ' aria-current="page"' : ""}>Map</a>
      </nav>
    </header>
  `;
}

function footer() {
  return `
    <footer class="site-footer">
      <button class="connect-bot" type="button" data-connect-bot>Connect a Bot</button>
    </footer>
  `;
}

function researchedBadge(property) {
  const bot = property.researchedBy || { name: "Greece House Scout", icon: "compass", accent: "#3d7f90" };
  const icon = BOT_ICONS[bot.icon] || BOT_ICONS.compass;
  return `
    <span class="bot-badge" style="--bot-accent: ${escapeHtml(bot.accent || "#3d7f90")}">
      <span class="bot-badge-icon">${icon}</span>
      ${escapeHtml(bot.name)}
    </span>
  `;
}

function reactionMark(property) {
  const reaction = getReaction(property.slug);
  if (reaction === "like") return `<span class="reaction-mark is-liked">Saved</span>`;
  if (reaction === "dislike") return `<span class="reaction-mark is-passed">Passed</span>`;
  return "";
}

function heartButton(slug, extraClass = "") {
  const saved = isFavorite(slug);
  return `
    <button
      class="heart-btn ${extraClass} ${saved ? "is-saved" : ""}"
      type="button"
      data-heart="${escapeHtml(slug)}"
      aria-pressed="${saved ? "true" : "false"}"
      aria-label="${saved ? "Remove from saved homes" : "Save this home"}"
    >${HEART_ICON}</button>
  `;
}

function passButton(slug, extraClass = "") {
  const passed = isPassed(slug);
  return `
    <button
      class="pass-btn ${extraClass} ${passed ? "is-passed" : ""}"
      type="button"
      data-pass="${escapeHtml(slug)}"
      aria-pressed="${passed ? "true" : "false"}"
      aria-label="${passed ? "Clear pass" : "Pass on this home"}"
    >${THUMB_ICON}</button>
  `;
}

function photoFigure(photo, index, extraClass = "") {
  return `
    <figure class="photo-figure ${extraClass}">
      <button class="photo-button" type="button" data-photo="${index}" aria-label="${escapeHtml(photo.caption || `Open photograph ${index + 1}`)}">
        <img
          class="stream-photo"
          src="${escapeHtml(photo.src)}"
          width="${photo.width || ""}"
          height="${photo.height || ""}"
          alt="${escapeHtml(photo.caption || "")}"
          loading="${index === 0 ? "eager" : "lazy"}"
        />
      </button>
      ${photo.caption ? `<figcaption class="photo-caption">${escapeHtml(photo.caption)}</figcaption>` : ""}
    </figure>
  `;
}

function renderIndex() {
  document.title = data.title;
  document.body.classList.remove("is-detail");
  const cards = data.properties
    .map((property) => {
      const hero = property.photos[property.heroIndex] || property.photos[0];
      const passed = isPassed(property.slug);
      return `
        <article class="home-card ${passed ? "is-passed" : ""} ${isFavorite(property.slug) ? "is-saved" : ""}">
          <a class="home-card-link" href="/property/${escapeHtml(property.slug)}" data-link>
            <img
              class="hero-photo"
              src="${escapeHtml(hero.src)}"
              width="${hero.width || ""}"
              height="${hero.height || ""}"
              alt="${escapeHtml(hero.caption || "")}"
            />
          </a>
          <div class="home-meta">
            <div class="home-kicker-row">
              ${researchedBadge(property)}
              ${reactionMark(property)}
            </div>
            <div class="home-title-row">
              <a class="home-card-link" href="/property/${escapeHtml(property.slug)}" data-link>
                <h2 class="home-title">${escapeHtml(property.title)}</h2>
              </a>
              ${heartButton(property.slug, "heart-btn-index")}
            </div>
            <a class="home-card-link" href="/property/${escapeHtml(property.slug)}" data-link>
              <p class="location-line">${escapeHtml(property.locationLine)}</p>
              <p class="price-line">${escapeHtml(property.priceLabel)}</p>
              <p class="spec-line">${escapeHtml(property.specLine)}</p>
              <span class="view-cue">View residence <span aria-hidden="true">→</span></span>
            </a>
          </div>
        </article>
      `;
    })
    .join("");

  app.innerHTML = `${header("shortlist")}<main class="home-list">${cards}</main>${footer()}`;
}

function mappedCountLabel(visible, total, unmapped) {
  if (mapBoundary) {
    return `${visible.length} ${visible.length === 1 ? "home" : "homes"} in this area`;
  }
  if (unmapped) {
    return `${total} ${total === 1 ? "home" : "homes"} · ${unmapped} without a map pin`;
  }
  return `${total} ${total === 1 ? "home" : "homes"}`;
}

function visibleMapProperties() {
  return data.properties.filter((property) => {
    if (!mapBoundary) return true;
    const point = readCoordinates(property);
    if (!point) return false;
    return pointInPolygon(point.lat, point.lng, mapBoundary);
  });
}

function mapListItem(property) {
  const hero = property.photos[property.heroIndex] || property.photos[0];
  const passed = isPassed(property.slug);
  const selected = property.slug === mapSelectedSlug;
  const unmapped = !hasCoordinates(property);
  return `
    <article
      class="map-list-card ${passed ? "is-passed" : ""} ${isFavorite(property.slug) ? "is-saved" : ""} ${selected ? "is-selected" : ""} ${unmapped ? "is-unmapped" : ""}"
      data-map-card="${escapeHtml(property.slug)}"
    >
      <button class="map-list-select" type="button" data-map-select="${escapeHtml(property.slug)}" aria-pressed="${selected ? "true" : "false"}">
        ${
          hero
            ? `<img class="map-list-photo" src="${escapeHtml(hero.src)}" alt="" />`
            : `<span class="map-list-photo is-empty"></span>`
        }
        <span class="map-list-copy">
          <span class="map-list-kicker">${reactionMark(property) || escapeHtml(property.locationLine)}</span>
          <span class="map-list-title">${escapeHtml(property.title)}</span>
          <span class="map-list-price">${escapeHtml(property.priceLabel)}</span>
          <span class="map-list-specs">${escapeHtml(property.specLine)}</span>
          ${unmapped ? `<span class="map-list-missing">Map pin pending</span>` : ""}
        </span>
      </button>
      <div class="map-list-actions">
        ${passButton(property.slug, "pass-btn-map")}
        ${heartButton(property.slug, "heart-btn-index")}
        <a class="map-list-link" href="/property/${escapeHtml(property.slug)}" data-link>View</a>
      </div>
    </article>
  `;
}

function renderMapList() {
  const list = document.querySelector("[data-map-list]");
  const count = document.querySelector("[data-map-count]");
  if (!list || !count) return;
  const visible = visibleMapProperties();
  const unmapped = data.properties.filter((property) => !hasCoordinates(property)).length;
  count.textContent = mappedCountLabel(visible, data.properties.length, unmapped);
  document.querySelectorAll("[data-clear-boundary]").forEach((button) => {
    button.hidden = !mapBoundary;
  });
  if (!visible.length) {
    list.innerHTML = `<p class="map-list-empty">${mapBoundary ? "No homes sit inside this boundary." : "No homes in the shortlist yet."}</p>`;
    return;
  }
  list.innerHTML = visible.map(mapListItem).join("");
}

function syncMapChrome() {
  const draw = document.querySelector("[data-draw-boundary]");
  const hint = document.querySelector("[data-draw-hint]");
  const page = document.querySelector(".map-page");
  if (draw) {
    draw.classList.toggle("is-active", mapDrawMode);
    draw.setAttribute("aria-pressed", mapDrawMode ? "true" : "false");
    draw.textContent = mapDrawMode ? "Drawing…" : "Draw";
  }
  if (hint) hint.hidden = !mapDrawMode;
  if (page) {
    page.dataset.mobileView = mapMobileView;
    page.classList.toggle("has-boundary", Boolean(mapBoundary));
  }
  document.querySelectorAll("[data-map-view]").forEach((button) => {
    const active = button.dataset.mapView === mapMobileView;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function selectMapProperty(slug, { source } = {}) {
  mapSelectedSlug = slug;
  document.querySelectorAll("[data-map-card]").forEach((card) => {
    const selected = card.dataset.mapCard === slug;
    card.classList.toggle("is-selected", selected);
    const button = card.querySelector("[data-map-select]");
    if (button) button.setAttribute("aria-pressed", selected ? "true" : "false");
  });
  if (scoutMap) {
    scoutMap.highlight(slug, {
      pan: source === "list",
      openPreview: source === "list" || source === "map",
    });
  }
  if (source === "map") {
    const card = document.querySelector(`[data-map-card="${CSS.escape(slug)}"]`);
    card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

function applyMapBoundary(ring) {
  mapBoundary = ring;
  if (scoutMap) {
    scoutMap.setBoundary(ring);
    scoutMap.setProperties(visibleMapProperties());
  }
  if (mapSelectedSlug && !visibleMapProperties().some((property) => property.slug === mapSelectedSlug)) {
    mapSelectedSlug = null;
  }
  renderMapList();
  syncMapChrome();
}

function renderMapPage() {
  document.title = `Map · ${data.title}`;
  document.body.classList.remove("is-detail");
  document.body.classList.add("is-map");
  const visible = visibleMapProperties();
  app.innerHTML = `
    ${header("map")}
    <div class="map-page" data-mobile-view="${escapeHtml(mapMobileView)}">
      <aside class="map-list-panel">
        <div class="map-list-toolbar">
          <p class="map-count" data-map-count></p>
          <button class="map-text-btn" type="button" data-clear-boundary hidden>Clear boundary</button>
        </div>
        <div class="map-list" data-map-list></div>
      </aside>
      <section class="map-stage" aria-label="Property map">
        <div class="map-stage-tools">
          <button class="map-tool-btn" type="button" data-draw-boundary aria-pressed="false">Draw</button>
          <button class="map-tool-btn" type="button" data-clear-boundary hidden>Reset</button>
          <p class="map-draw-hint" data-draw-hint hidden>Drag around an area, then release to filter.</p>
        </div>
        <div id="scout-map"></div>
      </section>
      <div class="map-mobile-switch" role="group" aria-label="Map or list">
        <button type="button" data-map-view="map">Map</button>
        <button type="button" data-map-view="list">List</button>
      </div>
    </div>
  `;
  renderMapList();
  syncMapChrome();

  const mapEl = document.getElementById("scout-map");
  scoutMap = createScoutMap(mapEl, {
    onSelect: (slug) => selectMapProperty(slug, { source: "map" }),
    onBoundary: (ring) => applyMapBoundary(ring),
    onDrawMode: (active) => {
      mapDrawMode = active;
      syncMapChrome();
    },
  });
  scoutMap.setProperties(visible, { fit: true });
  if (mapBoundary) scoutMap.setBoundary(mapBoundary);
  if (mapSelectedSlug) {
    scoutMap.highlight(mapSelectedSlug, { openPreview: false });
  }
}

function blueprintsSection(property) {
  const plans = Array.isArray(property.blueprints) ? property.blueprints : [];
  if (!plans.length) {
    return `
      <section class="blueprints">
        <p class="section-kicker">Floor plans</p>
        <p class="blueprint-empty">Floor plans not published by the agency — available upon broker request.</p>
      </section>
    `;
  }
  const figures = plans
    .map(
      (plan, index) => `
        <figure class="photo-figure">
          <button class="photo-button" type="button" data-blueprint="${index}" aria-label="${escapeHtml(plan.caption || `Open floor plan ${index + 1}`)}">
            <img class="stream-photo" src="${escapeHtml(plan.src)}" alt="${escapeHtml(plan.caption || "")}" />
          </button>
          ${plan.caption ? `<figcaption class="photo-caption">${escapeHtml(plan.caption)}</figcaption>` : ""}
        </figure>
      `,
    )
    .join("");
  return `
    <section class="blueprints">
      <p class="section-kicker">Floor plans</p>
      <div class="blueprint-list">${figures}</div>
    </section>
  `;
}

function renderProperty(property) {
  document.title = `${property.title} · ${data.title}`;
  document.body.classList.add("is-detail");
  const hero = property.photos[property.heroIndex] || property.photos[0];
  const viewIndex = Number.isInteger(property.viewPhotoIndex) ? property.viewPhotoIndex : null;
  const viewPhoto = viewIndex != null ? property.photos[viewIndex] : null;
  const facts = FACT_ROWS.map(
    ([label, key]) => `
      <div class="fact">
        <dt>${escapeHtml(label)}</dt>
        <dd>${escapeHtml(property.facts[key] || "")}</dd>
      </div>
    `,
  ).join("");

  const photos = property.photos.map((photo, index) => photoFigure(photo, index)).join("");

  app.innerHTML = `
    <div class="glass-bar">
      <a class="glass-btn glass-back" href="/" data-link aria-label="Back to shortlist">${CHEVRON_ICON}</a>
      <div class="glass-actions">
        ${passButton(property.slug, "glass-btn glass-pass")}
        ${heartButton(property.slug, "glass-btn glass-heart")}
      </div>
    </div>
    <article>
      <div class="detail-header">
        <div class="detail-meta detail-meta-flush">
          ${researchedBadge(property)}
          <h1 class="detail-title">${escapeHtml(property.title)}</h1>
          <p class="location-line">${escapeHtml(property.locationLine)}</p>
          <p class="price-line">${escapeHtml(property.priceLabel)}</p>
          <p class="spec-line">${escapeHtml(property.specLine)}</p>
          ${property.note ? `<p class="note">${escapeHtml(property.note)}</p>` : ""}
        </div>
      </div>
      <button class="photo-button detail-hero" type="button" data-photo="${property.heroIndex}" aria-label="Open hero photograph">
        <img
          class="hero-photo"
          src="${escapeHtml(hero.src)}"
          width="${hero.width || ""}"
          height="${hero.height || ""}"
          alt="${escapeHtml(hero.caption || "")}"
        />
      </button>
      ${hero.caption ? `<p class="photo-caption detail-hero-caption">${escapeHtml(hero.caption)}</p>` : ""}
      <section class="overview">
        <p class="section-kicker">The residence</p>
        <p class="overview-copy">${escapeHtml(property.overview)}</p>
      </section>
      ${
        viewPhoto
          ? `<section class="view-feature">
        <div class="view-copy">
          <p class="section-kicker">The View</p>
          ${property.viewNote ? `<p class="view-note">${escapeHtml(property.viewNote)}</p>` : ""}
        </div>
        <button class="photo-button view-photo" type="button" data-photo="${viewIndex}" aria-label="Open the view photograph">
          <img
            class="stream-photo"
            src="${escapeHtml(viewPhoto.src)}"
            width="${viewPhoto.width || ""}"
            height="${viewPhoto.height || ""}"
            alt="${escapeHtml(viewPhoto.caption || "")}"
          />
        </button>
        ${viewPhoto.caption ? `<p class="photo-caption view-caption">${escapeHtml(viewPhoto.caption)}</p>` : ""}
      </section>`
          : ""
      }
      <section class="realtor">
        <p class="section-kicker">Represented by</p>
        <p class="realtor-name">${escapeHtml(property.agency)}</p>
        <a class="listing-button" href="${escapeHtml(property.listingUrl)}" target="_blank" rel="noopener noreferrer">View full listing ↗</a>
      </section>
      <section class="facts">
        <p class="section-kicker">How it fits</p>
        <dl class="fact-list">${facts}</dl>
      </section>
      ${blueprintsSection(property)}
      <section class="map-section">
        <div class="map-wrap">
          <p class="map-label">Map</p>
          ${
            hasCoordinates(property)
              ? property.map.approximate
                ? `<p class="map-note">${escapeHtml(property.map.approxLabel)}</p>`
                : ""
              : `<p class="map-note">Map pin pending — this home is listed without coordinates.</p>`
          }
        </div>
        ${hasCoordinates(property) ? `<div id="map"></div><div class="map-wrap">${mapLegendHtml()}</div>` : ""}
      </section>
      <section class="photo-stream">${photos}</section>
    </article>
  `;

  const mapEl = document.getElementById("map");
  if (mapEl && hasCoordinates(property)) {
    mapInstance = renderMap(mapEl, property, data.landmarks[property.map?.island] || []);
  }

  app.querySelectorAll("[data-photo]").forEach((button) => {
    button.addEventListener("click", () => {
      lightbox.open(property.photos, Number(button.dataset.photo));
    });
  });
  app.querySelectorAll("[data-blueprint]").forEach((button) => {
    button.addEventListener("click", () => {
      lightbox.open(property.blueprints, Number(button.dataset.blueprint));
    });
  });
}

function renderMissing() {
  document.title = data.title;
  document.body.classList.remove("is-detail");
  app.innerHTML = `${header()}<p class="empty">This home is not in the shortlist.</p>${footer()}`;
}

function syncReactionButtons(slug) {
  const saved = isFavorite(slug);
  const passed = isPassed(slug);
  document.querySelectorAll(`[data-heart="${slug}"]`).forEach((button) => {
    button.classList.toggle("is-saved", saved);
    button.setAttribute("aria-pressed", saved ? "true" : "false");
    button.setAttribute("aria-label", saved ? "Remove from saved homes" : "Save this home");
  });
  document.querySelectorAll(`[data-pass="${slug}"]`).forEach((button) => {
    button.classList.toggle("is-passed", passed);
    button.setAttribute("aria-pressed", passed ? "true" : "false");
    button.setAttribute("aria-label", passed ? "Clear pass" : "Pass on this home");
  });
}

async function applyReaction(slug, tapped) {
  const reaction = nextReaction(slug, tapped);
  await saveReaction(slug, reaction);
  const property = propertyBySlug(slug);
  if (property) {
    property.reaction = reaction;
    property.likes = reaction === "like" ? 1 : 0;
    property.dislikes = reaction === "dislike" ? 1 : 0;
  }
  if (document.body.classList.contains("is-detail")) {
    syncReactionButtons(slug);
  } else if (document.body.classList.contains("is-map")) {
    syncReactionButtons(slug);
    const card = document.querySelector(`[data-map-card="${CSS.escape(slug)}"]`);
    if (card) {
      card.classList.toggle("is-saved", isFavorite(slug));
      card.classList.toggle("is-passed", isPassed(slug));
      const kicker = card.querySelector(".map-list-kicker");
      const property = propertyBySlug(slug);
      if (kicker && property) {
        kicker.innerHTML = reactionMark(property) || escapeHtml(property.locationLine);
      }
    }
  } else {
    render();
  }
}

function render() {
  destroyMap();
  document.body.classList.remove("is-map");
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/") {
    renderIndex();
    return;
  }
  if (path === "/map") {
    renderMapPage();
    return;
  }
  const match = path.match(/^\/property\/([^/]+)$/);
  if (match) {
    const property = propertyBySlug(decodeURIComponent(match[1]));
    if (property) {
      renderProperty(property);
      return;
    }
  }
  renderMissing();
}

async function openConnectBot() {
  const existing = document.querySelector(".connect-modal");
  if (existing) existing.remove();
  const modal = document.createElement("div");
  modal.className = "connect-modal";
  modal.innerHTML = `
    <div class="connect-card" role="dialog" aria-modal="true" aria-label="Connect a Bot">
      <button class="connect-close" type="button" aria-label="Close">×</button>
      <p class="section-kicker">Connect a Bot</p>
      <p class="connect-copy">Loading the submission details…</p>
    </div>
  `;
  document.body.appendChild(modal);
  modal.querySelector(".connect-close").addEventListener("click", () => modal.remove());
  modal.addEventListener("click", (event) => {
    if (event.target === modal) modal.remove();
  });
  try {
    const response = await fetch("/api/integration");
    const info = await response.json();
    modal.querySelector(".connect-copy").outerHTML = `
      <p class="connect-copy">POST a property to <code>${escapeHtml(info.post)}</code> with <code>Authorization: Bearer</code> and the ingest token from App Secrets.</p>
      <p class="connect-copy">${escapeHtml(info.note)}</p>
      <pre class="connect-schema">${escapeHtml(JSON.stringify(info.schema, null, 2))}</pre>
    `;
  } catch {
    modal.querySelector(".connect-copy").textContent = "The integration details could not be loaded.";
  }
}

document.addEventListener("click", (event) => {
  const heart = event.target.closest("[data-heart]");
  if (heart) {
    event.preventDefault();
    event.stopPropagation();
    const slug = heart.dataset.heart;
    applyReaction(slug, "like").then(() => {
      heart.classList.remove("is-pop");
      void heart.offsetWidth;
      heart.classList.add("is-pop");
    }).catch(() => {});
    return;
  }

  const pass = event.target.closest("[data-pass]");
  if (pass) {
    event.preventDefault();
    event.stopPropagation();
    applyReaction(pass.dataset.pass, "dislike").catch(() => {});
    return;
  }

  const connect = event.target.closest("[data-connect-bot]");
  if (connect) {
    openConnectBot();
    return;
  }

  const draw = event.target.closest("[data-draw-boundary]");
  if (draw && scoutMap) {
    scoutMap.setDrawMode(!scoutMap.isDrawMode());
    return;
  }

  const clearBoundary = event.target.closest("[data-clear-boundary]");
  if (clearBoundary && scoutMap) {
    scoutMap.clearBoundary();
    return;
  }

  const viewToggle = event.target.closest("[data-map-view]");
  if (viewToggle) {
    mapMobileView = viewToggle.dataset.mapView === "list" ? "list" : "map";
    syncMapChrome();
    scoutMap?.invalidate();
    return;
  }

  const select = event.target.closest("[data-map-select]");
  if (select) {
    selectMapProperty(select.dataset.mapSelect, { source: "list" });
    if (window.matchMedia("(max-width: 860px)").matches) {
      mapMobileView = "map";
      syncMapChrome();
      scoutMap?.invalidate();
    }
    return;
  }

  const link = event.target.closest("[data-link]");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(link.href, window.location.origin);
  if (url.origin !== window.location.origin) return;
  event.preventDefault();
  navigate(url.pathname);
});

window.addEventListener("popstate", () => {
  render();
});

window.addEventListener("resize", () => {
  scoutMap?.invalidate();
});

async function boot() {
  app.innerHTML = `<p class="empty">Loading the shortlist…</p>`;
  try {
    const response = await fetch("/api/properties");
    if (!response.ok) throw new Error("load failed");
    data = await response.json();
    rememberReactions(data.properties);
    await migrateLegacyFavorites(data.properties);
    rememberReactions(
      data.properties.map((property) => ({
        ...property,
        reaction: getReaction(property.slug),
      })),
    );
    render();
  } catch {
    app.innerHTML = `<p class="empty">The shortlist could not be loaded.</p>`;
  }
}

boot();
