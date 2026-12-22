import { placeOf } from "./session-key";

it("takes a place apart at its last slash", () => { expect(placeOf("a/b/t1")).toEqual(["a/b", "t1"]); });
