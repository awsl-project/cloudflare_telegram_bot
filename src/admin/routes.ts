import { configuration } from "./configuration";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { commands } from "../commands/admin";
import { bots } from "./bots";
import { diagnostics } from "./diagnostics";
import { devices } from "./devices";
import { records } from "./records";
import { reviews } from "./reviews";
import { workspace } from "./workspace";

export const admin = new Hono<HonoCustomType>()
    .route("/commands", commands)
    .route("/", configuration)
    .route("/", bots)
    .route("/", diagnostics)
    .route("/", workspace)
    .route("/", records)
    .route("/", reviews)
    .route("/", devices);
