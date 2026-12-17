import Person from "../../person";
export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) { return <Person id={(await params).id} />; }
