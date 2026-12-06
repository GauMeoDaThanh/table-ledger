"use strict";

const ChipScan = (() => {
  const profiles = {
    A: {
      name: "Type A · solid colors",
      colors: ["green", "red", "blue", "yellow"],
      thickness: 0.057
    },
    B: {
      name: "Type B · black with colored edges",
      colors: ["white", "red", "purple", "green", "yellow", "blue"],
      thickness: 0.077
    }
  };

  const swatches = {
    white: "#f5f3e7", red: "#f04d43", purple: "#bb85f4",
    green: "#33c490", yellow: "#f5d341", blue: "#48a9f3"
  };

  function pixelColor(r, g, b, type) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    if (max < 56) return null;
    if (chroma / max < 0.26) return type === "B" && max > 139 ? "white" : null;
    let hue = max === r ? (g - b) / chroma
      : max === g ? 2 + (b - r) / chroma
      : 4 + (r - g) / chroma;
    hue = (hue * 60 + 360) % 360;
    if (hue < (type === "B" ? 39 : 35) || hue >= 332) return "red";
    if (hue < 81) return "yellow";
    if (hue < 179) return "green";
    if (hue < (type === "B" ? 233 : 265)) return "blue";
    return type === "B" ? "purple" : null;
  }

  function estimate(pixels, type) {
    const { width, height, data } = pixels;
    const profile = profiles[type];
    const count = Math.max(1, Math.round(height / (width * profile.thickness)));
    if (count > 150 || height / count < 3) return null;
    const layers = [];
    for (let index = 0; index < count; index++) {
      const thickness = height / count;
      const votes = Object.fromEntries(profile.colors.map(color => [color, 0]));
      const y0 = Math.floor((index + 0.28) * thickness);
      const y1 = Math.ceil((index + 0.72) * thickness);
      for (let y = y0; y < y1; y++) {
        for (let x = Math.floor(width * 0.17); x < width * 0.83; x += 2) {
          const offset = 4 * (y * width + x);
          const color = pixelColor(data[offset], data[offset + 1], data[offset + 2], type);
          if (color) votes[color]++;
        }
      }
      const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1]);
      const [color, score] = ranked[0];
      const samples = Math.ceil((y1 - y0) * width * 0.33);
      layers.push(score >= samples * 0.07 && score > ranked[1][1] * 1.25 ? color : null);
    }
    return layers;
  }

  function valueOf(counts, values) {
    let total = 0;
    for (const [color, count] of Object.entries(counts)) {
      if (!count) continue;
      const value = values[color];
      if (!value) return null;
      total += count * value;
    }
    return total <= Ledger.maxAmount ? total : null;
  }

  return { profiles, swatches, estimate, valueOf };
})();
