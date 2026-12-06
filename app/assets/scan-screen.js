"use strict";

let scanPhotoRequest = 0;
let deliverScanPhoto;

function receiveChipPhoto(request, source) {
  if (request === scanPhotoRequest && deliverScanPhoto) deliverScanPhoto(source);
}

function configureChipScan(index, draft) {
  const current = game();
  let type = current.scanProfile?.type ?? "A";
  const values = current.scanProfile ? { [type]: { ...current.scanProfile.values } } : {};
  const options = Object.entries(ChipScan.profiles).map(([key, profile]) =>
    `<option value="${key}">${profile.name}</option>`).join("");
  const form = openDialog("Photo scan settings", `
    <label>Chip set<select name="chipSet">${options}</select></label>
    <p class="muted">Use one chip set per game. Enter the value of each color used in this session in thousands of đồng.</p>
    <div class="scan-values"></div>
    ${draft ? button("back-scan", "Back to scan") : button("manual", "Count manually")}`,
    "Save and scan", () => {
      const next = {};
      for (const input of form.querySelectorAll("[data-color]")) {
        if (!input.value.trim()) continue;
        const value = Ledger.fromThousands(input.value);
        if (!value) return "Enter positive values in thousands of đồng, or leave unused colors blank.";
        next[input.dataset.color] = value;
      }
      const scanned = current.players.filter(player => player.scanCount?.type === type);
      const newTotals = scanned.map(player => ChipScan.valueOf(player.scanCount.counts, next));
      if (newTotals.includes(null)) return "Check the values for colors with a saved count in this game.";
      if (commit(() => {
        current.scanProfile = { type, values: next };
        scanned.forEach((player, position) => { player.final = newTotals[position]; });
      })) openChipScan(index, draft);
    }, action => {
      if (action === "manual") countChips(index, "pieces");
      if (action === "back-scan") openChipScan(index, draft);
    });

  const select = form.elements.chipSet;
  const fields = form.querySelector(".scan-values");
  function showValues() {
    fields.innerHTML = ChipScan.profiles[type].colors.map(color => {
      const value = values[type]?.[color];
      return `<label class="scan-color-row"><span>${color}</span>
        <input data-color="${color}" inputmode="decimal" placeholder="k₫" value="${value ? thousands(value) : ""}">
      </label>`;
    }).join("");
  }
  select.value = type;
  select.onchange = () => {
    values[type] = Object.fromEntries([...fields.querySelectorAll("[data-color]")]
      .map(input => [input.dataset.color, Ledger.fromThousands(input.value)]));
    type = select.value;
    showValues();
  };
  showValues();
}

function openChipScan(index, draft) {
  const current = game();
  if (!current.scanProfile) {
    configureChipScan(index);
    return;
  }
  const player = current.players[index];
  const { type, values } = current.scanProfile;
  const profile = ChipScan.profiles[type];
  const request = ++scanPhotoRequest;
  const retained = draft?.type === type ? draft : null;
  const counts = player.scanCount?.type === type ? player.scanCount.counts : {};
  const fields = profile.colors.map(color => `<label class="scan-color-row">
    <span>${color}<small>${values[color] ? money(values[color]) : "Value unset"}</small></span>
    <input inputmode="numeric" data-color="${color}" value="${counts[color] || ""}" placeholder="0">
  </label>`).join("");
  const regions = retained?.regions ?? [];
  let photo = retained?.photo ?? null;
  let first = null;
  let imageVersion = 0;
  const form = openDialog("Scan " + escapeHTML(player.name) + "’s chips", `
    <p class="muted">${profile.name} · Beta</p>
    <div class="actions">${android?.pickChipPhoto ? button("pick-photo", "Choose photo") :
      '<label>Choose photo<input type="file" name="photo" accept="image/*"></label>'}
      ${button("scan-settings", "Chip values")}</div>
    <canvas class="scan-photo" aria-label="Photo of chip stacks" hidden></canvas>
    <p class="muted scan-status" role="status">Use a straight-on photo with the entire stack visible.</p>
    <div class="actions" data-edit-photo hidden>
      ${button("undo-stack", "Undo stack")}
      ${button("clear-stacks", "Reset counts")}
    </div>
    <div class="scan-values">${fields}</div>
    <p class="muted">Check and correct the estimates before saving.</p>
    <p>Total <output class="good"></output></p>
    ${button("manual", "Count manually")}`,
    "Save count", () => {
      const selected = readCounts();
      if (selected === null) return "Enter whole chip counts, or 0 if this player busted.";
      if (!inputs.some(input => input.value.trim())) return "Scan a stack or enter a count. Enter 0 if this player busted.";
      const total = ChipScan.valueOf(selected, values);
      if (total === null) return "Set a value for every color counted and check the total.";
      saved(() => {
        player.final = total;
        player.pieces = null;
        player.scanCount = { type, counts: selected };
      });
    }, action => {
      if (action === "scan-settings") configureChipScan(index, {
        type, regions, photo, width: canvas.width, height: canvas.height,
        counts: inputs.map(input => input.value)
      });
      if (action === "manual") countChips(index, "pieces");
      if (action === "pick-photo") android.pickChipPhoto(request);
      if (action === "clear-stacks") {
        inputs.forEach(input => { input.value = ""; });
        regions.length = 0;
        first = null;
        draw();
        update();
      }
      if (action === "undo-stack") {
        const region = regions.pop();
        if (!region) return;
        for (const input of inputs) {
          const removed = region.layers.filter(color => color === input.dataset.color).length;
          const remaining = (Ledger.integer(input.value) ?? 0) - removed;
          input.value = remaining > 0 ? remaining : "";
        }
        first = null;
        draw();
        update();
      }
    }, update);

  const canvas = form.querySelector("canvas");
  const status = form.querySelector(".scan-status");
  const inputs = [...form.querySelectorAll("[data-color]")];
  const undo = form.querySelector('[data-action="undo-stack"]');
  const output = form.querySelector("output");
  if (retained) inputs.forEach((input, position) => { input.value = retained.counts[position]; });

  function readCounts() {
    const entries = inputs.map(input => [input.dataset.color, Ledger.integer(input.value.trim() || "0", 99999)]);
    return entries.some(([, count]) => count === null) ? null : Object.fromEntries(entries);
  }

  function update() {
    const selected = readCounts();
    const total = selected && ChipScan.valueOf(selected, values);
    output.textContent = total === null ? "Check counts and chip values" : money(total);
    undo.disabled = !regions.length;
  }

  function draw() {
    if (!photo) return;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    context.lineWidth = Math.max(2, canvas.width / 230);
    for (const { x, y, width, height, layers } of regions) {
      context.strokeStyle = "#d9f5b8";
      context.strokeRect(x, y, width, height);
      layers.forEach((color, position) => {
        context.fillStyle = ChipScan.swatches[color] ?? "#9b9b9b";
        context.fillRect(x, y + (position + 0.18) * height / layers.length,
          canvas.width / 52, height / layers.length * 0.64);
      });
    }
    if (first) {
      context.fillStyle = "#d9f5b8";
      context.beginPath();
      context.arc(first.x, first.y, canvas.width / 80, 0, Math.PI * 2);
      context.fill();
    }
    status.textContent = first ? "Tap the opposite lower-right corner of the stack’s side."
      : "Tap the upper-left corner of a stack’s side, below the top face.";
    const unknown = regions.reduce((total, region) => total + region.layers.filter(color => !color).length, 0);
    if (unknown) status.textContent += ` Check ${unknown} gray ${unknown === 1 ? "layer" : "layers"} and add any missing chips.`;
  }

  function loadPhoto(source) {
    if (!form.isConnected || !dialog.open) return;
    if (!source) {
      status.textContent = "Couldn’t read that photo. Try a smaller or clearer image.";
      return;
    }
    const version = ++imageVersion;
    const image = new Image();
    image.onload = () => {
      if (!form.isConnected || !dialog.open || version !== imageVersion) return;
      photo = image;
      first = null;
      regions.length = 0;
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.hidden = false;
      form.querySelector("[data-edit-photo]").hidden = false;
      draw();
      update();
    };
    image.onerror = () => { if (version === imageVersion) status.textContent = "Couldn’t open that image."; };
    image.src = source;
  }

  deliverScanPhoto = loadPhoto;
  if (photo) {
    canvas.width = retained.width;
    canvas.height = retained.height;
    canvas.hidden = false;
    form.querySelector("[data-edit-photo]").hidden = false;
    draw();
  }
  if (form.elements.photo) {
    form.elements.photo.onchange = () => {
      const file = form.elements.photo.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => loadPhoto(reader.result);
      reader.onerror = () => loadPhoto(null);
      reader.readAsDataURL(file);
    };
  }

  canvas.onclick = event => {
    if (!photo) return;
    const bounds = canvas.getBoundingClientRect();
    const point = {
      x: Math.round((event.clientX - bounds.left) * canvas.width / bounds.width),
      y: Math.round((event.clientY - bounds.top) * canvas.height / bounds.height)
    };
    if (!first) {
      first = point;
      draw();
      return;
    }
    const x = Math.min(first.x, point.x);
    const y = Math.min(first.y, point.y);
    const width = Math.abs(point.x - first.x);
    const height = Math.abs(point.y - first.y);
    first = null;
    draw();
    if (width < 24 || height < 5 || x + width > canvas.width || y + height > canvas.height) {
      status.textContent = "Select the full visible side from its top-left to bottom-right.";
      return;
    }
    if (regions.some(region => x < region.x + region.width / 2 && x + width > region.x + region.width / 2 &&
        y < region.y + region.height / 2 && y + height > region.y + region.height / 2)) {
      status.textContent = "That stack is already marked. Use Undo stack to rescan it.";
      return;
    }
    const pixels = canvas.getContext("2d").getImageData(x, y, width, height);
    const layers = ChipScan.estimate(pixels, type);
    if (!layers || layers.every(color => !color)) {
      status.textContent = "Couldn’t estimate a count there. Select a clearer stack or enter counts below.";
      return;
    }
    regions.push({ x, y, width, height, layers });
    for (const input of inputs) {
      const added = layers.filter(color => color === input.dataset.color).length;
      if (added) input.value = (Ledger.integer(input.value) ?? 0) + added;
    }
    draw();
    update();
  };
  update();
}
