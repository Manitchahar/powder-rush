import { allNames as names } from "./routes.js";
import { dailyFor, utcDateStr } from "./missions.js";
const $ = (id) => document.getElementById(id);
const online = /^https?:$/.test(location.protocol);
export function readChallenge() {
  const dailyMatch = /^#daily=(\d{4}-\d{2}-\d{2})-(\d{1,9})$/.exec(
    location.hash,
  );
  if (dailyMatch) {
    const date = dailyMatch[1];
    const score = +dailyMatch[2];
    const [, mm, dd] = date.split("-").map(Number);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const { zone, seed } = dailyFor(date);
      return { zone, seed, score, daily: true, date };
    }
  }
  const match = /^#race=([0-9]|[12][0-9]|3[01])-(\d{1,8})-(\d{1,9})$/.exec(location.hash);
  return match ? { zone: +match[1], seed: +match[2], score: +match[3] } : null;
}
function drawRoundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
const CARD_W = 900;
const CARD_H = 1600;
const CAP_W = 450;
const CAP_H = 800;
const MAX_CAPTURES = 2;

export function createCard(view) {
  // Defer allocating the half-res capture buffer until first capture()
  // so page load does zero offscreen canvas work, and cap at 2 moments/run
  // so gameplay never stalls on repeated GPU->2D readbacks.
  let shot = null;
  let ctx = null;
  let rank = -1;
  let captures = 0;
  if ($("share")) $("share").hidden = !online;
  function capture(s, h, flip) {
    if (captures >= MAX_CAPTURES || !view || view.width <= 0 || view.height <= 0)
      return;
    // Slot 1: first cruise (s > 17) or early jump/flip.
    // Slot 2: only upgrade to a big air (2) or mid-flip hero moment (3).
    const value =
      flip > 0.026 && flip < 0.11 ? 3 : h > 1.3 ? 2 : s > 17 ? 1 : 0;
    if (value < 1 || value <= rank) return;
    if (captures === 1 && value < 2) return;
    if (!shot) {
      shot = document.createElement("canvas");
      shot.width = CAP_W;
      shot.height = CAP_H;
      ctx = shot.getContext("2d", { alpha: false });
    }
    if (!ctx) return;
    rank = value;
    captures++;
    const f = Math.max(CAP_W / view.width, CAP_H / view.height);
    ctx.drawImage(
      view,
      (CAP_W - view.width * f) / 2,
      (CAP_H - view.height * f) / 2,
      view.width * f,
      view.height * f,
    );
  }
  function finish(m, coins, from, seed, extra = {}) {
    const score = Math.floor(m);
    const isDaily = !!extra?.daily;
    const date = extra?.date || utcDateStr();
    const closeCalls = Math.floor(Number(extra?.closeCalls) || 0);
    const tricks = Math.floor(Number(extra?.tricks) || 0);
    const maxCombo = Math.floor(Number(extra?.maxCombo) || 0);
    const replay = extra?.replay;
    const url = new URL(location.href);
    url.search = "";
    url.hash = isDaily
      ? "daily=" + date + "-" + score
      : "race=" + from + "-" + seed + "-" + score;
    const text = isDaily
      ? "I rode " +
        score +
        " m on today's Daily Slope (" +
        date +
        ") in Powder Rush. Beat my run!"
      : "I rode " +
        score +
        " m from " +
        names[from] +
        " in Powder Rush. Beat my run!";
    const shareBtn = $("share");
    if (shareBtn) {
      shareBtn.textContent = isDaily ? "SHARE DAILY" : "CHALLENGE";
      shareBtn.onclick = async () => {
        if (navigator.share) {
          try {
            await navigator.share({
              title: "Powder Rush",
              text,
              url: url.href,
            });
            return;
          } catch (err) {
            if (err.name === "AbortError") return;
          }
        }
        try {
          await navigator.clipboard.writeText(url.href);
          shareBtn.textContent = "LINK COPIED";
        } catch {
          const linkInput = $("link-text");
          if (linkInput) {
            linkInput.hidden = false;
            linkInput.value = url.href;
            linkInput.select();
          }
        }
      };
    }
    const clipBtn = $("clip");
    if (clipBtn) {
      const canDownloadClip = !!replay?.hasClip?.();
      clipBtn.hidden = !canDownloadClip;
      clipBtn.onclick = canDownloadClip ? () => replay.download(score) : null;
    }
    const cardBtn = $("card");
    if (cardBtn) {
      cardBtn.onclick = () => {
        const art = document.createElement("canvas");
        art.width = CARD_W;
        art.height = CARD_H;
        const c = art.getContext("2d");
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = "high";
        if (shot) {
          c.drawImage(shot, 0, 0, CARD_W, CARD_H);
        } else if (view && view.width > 0 && view.height > 0) {
          const f = Math.max(CARD_W / view.width, CARD_H / view.height);
          c.drawImage(
            view,
            (CARD_W - view.width * f) / 2,
            (CARD_H - view.height * f) / 2,
            view.width * f,
            view.height * f,
          );
        }
        const shade = c.createLinearGradient(0, 0, 0, 1600);
        for (const [at, color] of [
          [0, "#04244ea8"],
          [0.28, "#04244e00"],
          [0.62, "#04244e00"],
          [1, "#031d49fc"],
        ])
          shade.addColorStop(at, color);
        c.fillStyle = shade;
        c.fillRect(0, 0, 900, 1600);
        const logo = $("logo");
        let logoBottom = 340;
        if (logo && logo.naturalWidth > 0) {
          const lw = 580;
          const lh = (lw * logo.naturalHeight) / logo.naturalWidth;
          c.drawImage(logo, 160, 60, lw, lh);
          logoBottom = 60 + lh;
        }
        if (isDaily) {
          const bw = 420;
          const bh = 74;
          const bx = (900 - bw) / 2;
          const by = Math.max(240, logoBottom + 18);
          c.save();
          const gold = c.createLinearGradient(0, by, 0, by + bh);
          gold.addColorStop(0, "#ffe44d");
          gold.addColorStop(1, "#ff9f0a");
          drawRoundRect(c, bx, by, bw, bh, bh / 2);
          c.shadowColor = "rgba(4,24,62,0.55)";
          c.shadowBlur = 16;
          c.shadowOffsetY = 6;
          c.fillStyle = gold;
          c.fill();
          c.shadowColor = "transparent";
          c.lineWidth = 6;
          c.strokeStyle = "#fff";
          c.stroke();
          c.font = "38px Lilita, sans-serif";
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillStyle = "#103260";
          c.fillText("DAILY SLOPE", 450, by + bh / 2 + 2);
          c.restore();
          c.font = "28px Lilita, sans-serif";
          c.textAlign = "center";
          c.lineJoin = "round";
          c.strokeStyle = "#092654";
          c.lineWidth = 6;
          c.fillStyle = "#fff3a6";
          c.strokeText(date, 450, by + bh + 34);
          c.fillText(date, 450, by + bh + 34);
        }
        const statBadges = [];
        if (tricks > 0)
          statBadges.push(tricks + (tricks === 1 ? " TRICK" : " TRICKS"));
        if (maxCombo > 1) statBadges.push("×" + maxCombo + " COMBO");
        if (closeCalls > 0)
          statBadges.push(
            closeCalls + (closeCalls === 1 ? " CLOSE CALL" : " CLOSE CALLS"),
          );
        const hasStats = statBadges.length > 0;
        const title = (str, y, pt, fill) => {
          c.font = pt + "px Lilita, sans-serif";
          c.textAlign = "center";
          c.lineJoin = "round";
          c.strokeStyle = "#092654";
          c.lineWidth = pt * 0.12;
          c.fillStyle = fill;
          c.strokeText(str, 450, y, 825);
          c.fillText(str, 450, y, 825);
        };
        title(score + " m", hasStats ? 1296 : 1352, 145, "#fff");
        title(
          names[from].toUpperCase() + "   /   " + coins + " COINS",
          hasStats ? 1378 : 1436,
          49,
          "#ffdc48",
        );
        if (hasStats) {
          c.font = "31px Lilita, sans-serif";
          c.textBaseline = "middle";
          const padX = 24;
          const gap = 16;
          const hPill = 54;
          const widths = statBadges.map(
            (s) => Math.ceil(c.measureText(s).width) + padX * 2,
          );
          const totalW =
            widths.reduce((a, b) => a + b, 0) + gap * (statBadges.length - 1);
          let px = (900 - totalW) / 2;
          const py = 1422;
          statBadges.forEach((label, i) => {
            const w = widths[i];
            c.save();
            drawRoundRect(c, px, py, w, hPill, hPill / 2);
            c.fillStyle = "rgba(8, 38, 82, 0.85)";
            c.fill();
            c.lineWidth = 3;
            c.strokeStyle = "#7fe6ff";
            c.stroke();
            c.textAlign = "center";
            c.fillStyle = "#fff";
            c.fillText(label, px + w / 2, py + hPill / 2 + 2);
            c.restore();
            px += w + gap;
          });
          c.textBaseline = "alphabetic";
        }
        title(
          online ? location.host : "CAN YOU BEAT MY RUN?",
          1538,
          36,
          "#a4eeff",
        );
        art.toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "Powder-Rush-" + score + "m.png";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        });
      };
    }
  }
  return {
    capture,
    finish,
    reset() {
      rank = -1;
      captures = 0;
    },
  };
}