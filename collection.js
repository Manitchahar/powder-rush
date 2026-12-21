import { kits } from "./gear.js";

const $ = (id) => document.getElementById(id);
export function createCollection(rider, read, save, coins, mode, sound) {
  const unlocked = () => kits.findLastIndex((item) => coins() >= item.price);
  let equipped = Math.max(0, Math.min(unlocked(), Math.floor(read("kit"))));
  let selected = equipped;
  rider.wear(equipped);
  const dots = kits.map(() => {
    const dot = document.createElement("i");
    $("kit-dots").append(dot);
    return dot;
  });
  function show(id) {
    selected = (id + kits.length) % kits.length;
    const kit = kits[selected];
    const left = kit.price - coins();
    rider.wear(selected);
    $("kit-name").textContent = kit.name;
    $("wear").disabled = left > 0;
    $("wear").textContent =
      left > 0
        ? left + " COINS TO GO"
        : selected === equipped
          ? "EQUIPPED"
          : "EQUIP";
    $("reward").textContent =
      left > 0
        ? coins() + " / " + kit.price + " LIFETIME COINS"
        : "OUTFIT " + (selected + 1) + " OF " + kits.length;
    dots.forEach((dot, i) => dot.classList.toggle("chosen", i === selected));
  }
  function close() {
    rider.wear(equipped);
    mode("menu");
  }
  function page(dir) {
    sound.fx("click");
    show(selected + dir);
  }
  function refresh() {
    $("new-kit").hidden = read("viewed") >= unlocked();
  }
  $("gear").onclick = () => {
    sound.unlock();
    sound.fx("click");
    mode("outfits");
    show($("new-kit").hidden ? equipped : unlocked());
    save("viewed", unlocked());
    refresh();
  };
  $("kit-next").innerHTML = $("next").innerHTML;
  $("kit-prev").innerHTML = $("back").innerHTML;
  $("kit-next").onclick = () => page(1);
  $("kit-prev").onclick = () => page(-1);
  $("exit-kit").onclick = close;
  $("wear").onclick = () => {
    if (selected > unlocked()) return;
    if (equipped !== selected) sound.fx("goal");
    equipped = selected;
    save("kit", equipped);
    close();
  };
  refresh();
  return {
    key(k) {
      if (k === "ArrowLeft" || k === "ArrowRight")
        page(k === "ArrowLeft" ? -1 : 1);
      if (k === "Escape") close();
      if (k === "Space" || k === "Enter") $("wear").click();
    },
    reward() {
      const kit = kits.find((item) => coins() === item.price);
      if (!kit) return;
      refresh();
      return kit.name;
    },
  };
}
