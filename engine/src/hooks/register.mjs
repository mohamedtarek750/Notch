// Registers the resolve hook that lets the reference server modules find their packages here.
import { register } from "node:module";

register("./resolve.mjs", import.meta.url);
