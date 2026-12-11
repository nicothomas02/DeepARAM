import Link from "./Link";
import type { ComponentProps } from "react";

// A link in a list (tier rows, table cells, champion and item grids): the site's Link, which loads its page only
// when it is pointed at, touched or focused (a list of a few hundred plain links kept the network busy for half a
// minute). Kept as its own name for the many lists that use it.
export default function RowLink(props: Omit<ComponentProps<typeof Link>, "href" | "prefetch"> & { href: string }) {
  return <Link {...props} />;
}
