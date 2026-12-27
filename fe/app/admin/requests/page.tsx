import RequestsView from "@/components/admin/requests/requests-view";

export const metadata = { title: "Yêu cầu cần xử lý" };

export default function AdminRequestsPage() {
  return (
    <main className="min-h-screen bg-gray-50">
      <RequestsView
        homeHref="/"
        className="mx-auto max-w-7xl p-4 lg:h-dvh lg:px-6"
      />
    </main>
  );
}
