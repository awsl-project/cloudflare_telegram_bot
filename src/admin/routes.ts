import { discordAdmin } from "./discord";
import { configuration } from "./configuration";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { commands } from "../commands/admin";
import { bots } from "./bots";
import { devices } from "./devices";
import { records } from "./records";
import { reviews } from "./reviews";
import { workspace } from "./workspace";

export const admin = new Hono<HonoCustomType>()
    .route("/discord", discordAdmin)
    .route("/commands", commands)
    .route("/", configuration)
    .route("/", bots)
    .route("/", workspace)
    .route("/", records)
    .route("/", reviews)
    .route("/", devices);
