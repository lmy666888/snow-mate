import clip from "clip";
import { threeEngine } from "./three/engine";
import { run } from "./ui";
run(clip, (host, ready) => {
  const engine = threeEngine(host, clip);
  setTimeout(ready);
  return engine;
});
