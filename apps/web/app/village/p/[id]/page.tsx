import PostView from "../../post-view";
export default async function PostPage({ params }: { params: Promise<{ id: string }> }) { return <PostView id={(await params).id} />; }
