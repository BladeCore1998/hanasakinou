import { createRoot } from "react-dom/client";
import { Arcade } from "./arcade";
import "./base.css";
import "../../app/(user)/games/encore.css";

createRoot(document.getElementById("root")!).render(<Arcade/>);
