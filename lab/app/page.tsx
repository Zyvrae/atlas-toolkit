import { SpineSection } from "@/components/site/spine-section";

export default function HomePage() {
  return (
    <main className="flex-1">
      <div className="p-8">
        <h1 className="text-3xl font-semibold">Home</h1>
      </div>
      <SpineSection />
    </main>
  );
}
