// The seven classic slopes: everything the opening farm does not need. main.js loads this
// module only for a classic start, so it stays out of the first download.
import { createWorld } from "./world.js";
import { createWildlife } from "./wildlife.js";
import { createFestival } from "./festival.js";
import { createFauna } from "./fauna.js";
import { createDolphins } from "./dolphins.js";
import { createExpress } from "./express.js";
import { createPowerups } from "./powerups.js";
import { createRivals } from "./rivals.js";

export function createClassic(group, sky) {
  return {
    world: createWorld(group, sky),
    wildlife: createWildlife(group),
    festival: createFestival(group),
    fauna: createFauna(group),
    dolphins: createDolphins(group),
    express: createExpress(group),
    powerups: createPowerups(group),
    rivals: createRivals(group),
  };
}
