import { GraphView } from "@/components/GraphView";
import { getBrain } from "@/lib/brain";

export const metadata = { title: "Graph" };

export default async function GraphPage(props: PageProps<"/graph">) {
  const { focus } = await props.searchParams;
  const brain = await getBrain();
  return <GraphView nodes={brain.graph.nodes} edges={brain.graph.edges} focus={typeof focus === "string" ? focus : undefined} />;
}
