// Commits: the branch's commits since its base, for the vsc layout's right panel. One mod,
// two roles: the list (a layout block) and, with props.diff, a file's diff as a pane.
import { View } from "gpui-kit";
import { props } from "herdr";
import CommitsPanel from "./panel.js";
import DiffView from "./diff.js";

export default class VscCommits extends View {
  init(p, cx) {
    this.part = props()?.diff ? new DiffView() : new CommitsPanel();
    this.part.init(p, cx);
  }

  render(cx) {
    return this.part.render(cx);
  }
}
