/**
 * EXCERPT from Twenty UI getting-started docs, not original work.
 * Source: https://docs.twenty.com/ui/getting-started
 * Context: liked post https://x.com/twentycrm/status/2118056653861896668
 *   “Twenty UI is here. 79 components and a Figma file, all open source.”
 *
 * The post itself only attached a video. The install path below was
 * confirmed from official docs (yarn add twenty-ui).
 *
 * License: check the twentyhq/twenty repository before use (GitHub: Other).
 */
import { Field, Input } from "twenty-ui/primitives/input";
import { ThemeProvider } from "twenty-ui/theme";

import "twenty-ui/style.css";
import "twenty-ui/theme-light.css";

export const App = () => (
  <ThemeProvider colorScheme="light">
    <Field.Root>
      <Field.Label>Email</Field.Label>
      <Input name="email" type="email" placeholder="you@example.com" />
      <Field.Description>Use your work email address.</Field.Description>
    </Field.Root>
  </ThemeProvider>
);
