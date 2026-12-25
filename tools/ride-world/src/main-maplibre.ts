import clip from "clip";
import { maplibreEngine } from "./maplibre/engine";
import { run } from "./ui";
run(clip, (host, ready) => maplibreEngine(host, clip, ready));
