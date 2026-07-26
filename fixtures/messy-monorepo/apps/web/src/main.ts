// Cross-package imports through workspace protocol. Resolving these means
// reading each package's `exports`/`main` and mapping the specifier back to a
// file inside the repo — not treating `@fixture/core` as a third-party package.
import { createUser } from "@fixture/core";
import { renderButton } from "@fixture/ui";

const user = createUser("Ada");
console.log(renderButton(user.name));
