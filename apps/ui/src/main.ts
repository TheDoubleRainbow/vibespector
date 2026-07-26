import { mount } from "svelte";
import App from "./App.svelte";
import { initView } from "./lib/state/view.svelte.js";
import "./app.css";

const target = document.getElementById("app");
if (target === null) throw new Error("Missing #app mount point.");

// Before mount, so the first render is already the view the URL asked for
// rather than the default one replaced a frame later.
initView();

export default mount(App, { target });
