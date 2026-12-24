import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { compactPrice, hasCoordinates, simplifyRing } from "./geo.js";

const TILES = "https://tile.openstreetmap.de/{z}/{x}/{y}.png";
const GREECE_CENTER = [37.4, 25.2];

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function priceIcon(property, active) {
  const approx = property.map?.approximate ? " is-approx" : "";
  const selected = active ? " is-active" : "";
  return L.divIcon({
    className: "price-pill-wrap",
    html: `<button class="price-pill${approx}${selected}" type="button" tabindex="-1">${escapeHtml(compactPrice(property.priceEur))}</button>`,
    iconSize: [76, 30],
    iconAnchor: [38, 30],
    popupAnchor: [0, -28],
  });
}

export function previewHtml(property) {
  const hero = property.photos?.[property.heroIndex] || property.photos?.[0];
  const photo = hero
    ? `<img class="map-preview-photo" src="${escapeHtml(hero.src)}" alt="${escapeHtml(hero.caption || property.title)}" />`
    : `<div class="map-preview-photo is-empty"></div>`;
  const pinNote = property.map?.approximate
    ? `<p class="map-preview-note">${escapeHtml(property.map.approxLabel || "Approximate location")}</p>`
    : "";
  return `
    <article class="map-preview">
      ${photo}
      <div class="map-preview-body">
        <h3 class="map-preview-title">${escapeHtml(property.title)}</h3>
        <p class="map-preview-price">${escapeHtml(property.priceLabel)}</p>
        <p class="map-preview-specs">${escapeHtml(property.specLine)}</p>
        ${pinNote}
        <a class="map-preview-link" href="/property/${escapeHtml(property.slug)}" data-link>View residence <span aria-hidden="true">→</span></a>
      </div>
    </article>
  `;
}

export function createScoutMap(container, options = {}) {
  const {
    onSelect = () => {},
    onBoundary = () => {},
    onDrawMode = () => {},
  } = options;

  const map = L.map(container, {
    scrollWheelZoom: true,
    zoomControl: false,
    attributionControl: true,
    tap: true,
  });

  L.control.zoom({ position: "topright" }).addTo(map);

  L.tileLayer(TILES, {
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(map);

  map.setView(GREECE_CENTER, 8);

  const markers = new Map();
  const origins = new Map();
  let properties = [];
  let selectedSlug = null;
  let boundaryLayer = null;
  let draftLine = null;
  let drawMode = false;
  let drawing = false;
  let draftPoints = [];
  let fitted = false;

  const drawLayer = L.DomUtil.create("div", "draw-capture", container);
  drawLayer.setAttribute("aria-hidden", "true");

  function mappedProperties() {
    return properties.filter(hasCoordinates);
  }

  function fitToProperties() {
    const mapped = mappedProperties();
    if (!mapped.length) {
      map.setView(GREECE_CENTER, 7);
      return;
    }
    const bounds = L.latLngBounds(mapped.map((property) => [property.map.lat, property.map.lng]));
    map.fitBounds(bounds.pad(0.28), { padding: [48, 48], maxZoom: 11 });
  }

  function refreshMarker(property) {
    const marker = markers.get(property.slug);
    if (!marker) return;
    marker.setIcon(priceIcon(property, property.slug === selectedSlug));
    marker.setZIndexOffset(property.slug === selectedSlug ? 900 : 400);
  }

  function clearMarkers() {
    for (const marker of markers.values()) marker.remove();
    markers.clear();
    origins.clear();
  }

  let separating = false;

  function setMarkerLatLng(marker, latLng) {
    const current = marker.getLatLng();
    if (Math.abs(current.lat - latLng.lat) < 1e-9 && Math.abs(current.lng - latLng.lng) < 1e-9) {
      return;
    }
    marker.setLatLng(latLng);
  }

  function separateOverlappingPills() {
    if (separating) return;
    separating = true;
    try {
      separateOverlappingPillsNow();
    } finally {
      separating = false;
    }
  }

  function separateOverlappingPillsNow() {
    const items = [...markers.entries()].map(([slug, marker]) => ({
      slug,
      marker,
      origin: origins.get(slug),
    }));
    for (const item of items) {
      if (item.origin) setMarkerLatLng(item.marker, item.origin);
    }
    const minDist = 78;
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = map.latLngToContainerPoint(items[i].marker.getLatLng());
          const b = map.latLngToContainerPoint(items[j].marker.getLatLng());
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist >= minDist) continue;
          const angle = dist < 1 ? Math.PI / 5 : Math.atan2(dy, dx);
          const push = (minDist - dist) / 2 + 1;
          setMarkerLatLng(
            items[i].marker,
            map.containerPointToLatLng(L.point(a.x - Math.cos(angle) * push, a.y - Math.sin(angle) * push)),
          );
          setMarkerLatLng(
            items[j].marker,
            map.containerPointToLatLng(L.point(b.x + Math.cos(angle) * push, b.y + Math.sin(angle) * push)),
          );
        }
      }
    }
  }

  function renderMarkers() {
    clearMarkers();
    for (const property of mappedProperties()) {
      const marker = L.marker([property.map.lat, property.map.lng], {
        icon: priceIcon(property, property.slug === selectedSlug),
        zIndexOffset: property.slug === selectedSlug ? 900 : 400,
        keyboard: true,
        title: `${property.title}, ${property.priceLabel}`,
        riseOnHover: true,
      }).addTo(map);
      marker.bindPopup(previewHtml(property), {
        className: "map-preview-popup",
        closeButton: true,
        maxWidth: 280,
        minWidth: 240,
        autoPan: true,
        autoPanPadding: [28, 28],
      });
      marker.on("click", () => {
        selectedSlug = property.slug;
        for (const item of mappedProperties()) refreshMarker(item);
        onSelect(property.slug, { source: "map" });
      });
      markers.set(property.slug, marker);
      origins.set(property.slug, L.latLng(property.map.lat, property.map.lng));
    }
    separateOverlappingPills();
  }

  function setDraftLine(points) {
    if (draftLine) {
      draftLine.setLatLngs(points);
      return;
    }
    draftLine = L.polyline(points, {
      color: "#1a1a1a",
      weight: 2,
      opacity: 0.9,
      dashArray: "6 6",
      interactive: false,
    }).addTo(map);
  }

  function clearDraft() {
    if (draftLine) {
      draftLine.remove();
      draftLine = null;
    }
    draftPoints = [];
    drawing = false;
  }

  function setBoundary(ring) {
    if (boundaryLayer) {
      boundaryLayer.remove();
      boundaryLayer = null;
    }
    if (!ring?.length) return;
    boundaryLayer = L.polygon(ring, {
      color: "#1a1a1a",
      weight: 2,
      opacity: 0.92,
      fillColor: "#1a1a1a",
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(map);
  }

  function latLngFromEvent(event) {
    const rect = container.getBoundingClientRect();
    return map.containerPointToLatLng(
      L.point(event.clientX - rect.left, event.clientY - rect.top),
    );
  }

  function finishDraw() {
    if (!drawing) return;
    drawing = false;
    const ring = simplifyRing(draftPoints);
    clearDraft();
    if (ring.length < 3) return;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first.lat !== last.lat || first.lng !== last.lng) ring.push({ ...first });
    setBoundary(ring);
    setDrawMode(false);
    onBoundary(ring);
  }

  function onPointerDown(event) {
    if (!drawMode) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    drawing = true;
    draftPoints = [latLngFromEvent(event)];
    setDraftLine(draftPoints);
    try {
      drawLayer.setPointerCapture(event.pointerId);
    } catch {
      // Some browsers reject capture if the pointer already ended.
    }
  }

  function onPointerMove(event) {
    if (!drawing) return;
    event.preventDefault();
    const next = latLngFromEvent(event);
    const prev = draftPoints[draftPoints.length - 1];
    if (prev && Math.hypot(next.lat - prev.lat, next.lng - prev.lng) < 0.00004) return;
    draftPoints.push(next);
    setDraftLine(draftPoints);
  }

  function onPointerUp(event) {
    if (!drawing) return;
    event.preventDefault();
    finishDraw();
  }

  drawLayer.addEventListener("pointerdown", onPointerDown);
  drawLayer.addEventListener("pointermove", onPointerMove);
  drawLayer.addEventListener("pointerup", onPointerUp);
  drawLayer.addEventListener("pointercancel", onPointerUp);

  function setDrawMode(next) {
    drawMode = Boolean(next);
    container.classList.toggle("is-drawing", drawMode);
    drawLayer.classList.toggle("is-active", drawMode);
    if (drawMode) {
      map.dragging.disable();
      map.doubleClickZoom.disable();
      map.boxZoom.disable();
      map.keyboard.disable();
      if (map.tap) map.tap.disable();
      clearDraft();
    } else {
      map.dragging.enable();
      map.doubleClickZoom.enable();
      map.boxZoom.enable();
      map.keyboard.enable();
      if (map.tap) map.tap.enable();
      clearDraft();
    }
    onDrawMode(drawMode);
  }

  function setProperties(nextProperties, { fit = false } = {}) {
    properties = Array.isArray(nextProperties) ? nextProperties : [];
    if (selectedSlug && !properties.some((property) => property.slug === selectedSlug)) {
      selectedSlug = null;
      map.closePopup();
    }
    renderMarkers();
    if (fit || !fitted) {
      fitToProperties();
      fitted = true;
    }
    separateOverlappingPills();
  }

  function highlight(slug, { pan = false, openPreview = false } = {}) {
    selectedSlug = slug || null;
    for (const property of mappedProperties()) refreshMarker(property);
    const property = properties.find((item) => item.slug === slug);
    const marker = slug ? markers.get(slug) : null;
    if (pan && property && hasCoordinates(property)) {
      map.panTo(marker ? marker.getLatLng() : [property.map.lat, property.map.lng], { animate: true });
    }
    if (openPreview && marker) marker.openPopup();
    if (!slug) map.closePopup();
  }

  function clearBoundary() {
    setBoundary(null);
    clearDraft();
    setDrawMode(false);
    onBoundary(null);
  }

  map.on("zoomend", separateOverlappingPills);

  requestAnimationFrame(() => {
    map.invalidateSize();
    fitToProperties();
    separateOverlappingPills();
    fitted = true;
  });

  return {
    map,
    setProperties,
    highlight,
    setDrawMode,
    isDrawMode: () => drawMode,
    setBoundary,
    clearBoundary,
    fitToProperties,
    invalidate() {
      map.invalidateSize();
    },
    destroy() {
      map.off("zoomend", separateOverlappingPills);
      drawLayer.removeEventListener("pointerdown", onPointerDown);
      drawLayer.removeEventListener("pointermove", onPointerMove);
      drawLayer.removeEventListener("pointerup", onPointerUp);
      drawLayer.removeEventListener("pointercancel", onPointerUp);
      drawLayer.remove();
      clearMarkers();
      map.remove();
    },
  };
}
