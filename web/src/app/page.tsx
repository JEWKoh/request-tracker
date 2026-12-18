import { CreateRequestForm, RequestList } from '../features/requests'

export default function Page() {
  return (
    <main>
      <h1>Request Tracker</h1>
      <CreateRequestForm />
      <section aria-labelledby="requests-heading">
        <h2 id="requests-heading">Requests</h2>
        <RequestList />
      </section>
    </main>
  )
}
