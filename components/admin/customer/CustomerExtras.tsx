'use client';

/**
 * Admin > Customers > one customer: the pets we know about, the Quiz tab and the Emails tab.
 * Data comes from /api/admin/customers/[id]/profile-extras (read-only). A block that could not be read
 * arrives as { unavailable: true } and says so; the other blocks still show.
 */
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BASIS_WORDS } from '@/lib/marketing/consent-copy';
import type { EmailView, KnownPet, OfferView, PreviewView, QuizResultView } from '@/lib/admin/customer-pets';

type Unavailable = { unavailable: true };
type Block<T> = T | Unavailable;
const isUnavailable = (b: unknown): b is Unavailable => !!b && (b as any).unavailable === true;

export interface ProfileExtras {
  pets: Block<{ items: KnownPet[]; missing: string[] }>;
  quizResults: Block<{ items: QuizResultView[] }>;
  emails: {
    sent: Block<{ items: EmailView[]; opensKnown: boolean }>;
    previews: Block<{ items: PreviewView[] }>;
    offers: Block<{ items: OfferView[] }>;
    consent: Block<{ current: any[]; history: any[] }>;
  };
}

/** Number shown on the Pets tab: every pet we know about, or just the saved ones until the extras load */
export const knownPetCount = (extras: ProfileExtras | null, savedCount: number) =>
  extras && !isUnavailable(extras.pets) ? Math.max(extras.pets.items.length, savedCount) : savedCount;

const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const words = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ') : '');
const shrink = (url: string, w = 240) => (url.includes('/image/upload/') ? url.replace('/image/upload/', `/image/upload/c_limit,w_${w},f_auto,q_auto/`) : url);
const animalWord = (a: 'dog' | 'cat' | null) => (a === 'dog' ? 'Dog' : a === 'cat' ? 'Cat' : '');

function Loading() {
  return <div className="flex items-center justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600" /></div>;
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-gray-600">{children}</p>;
}
function Unreadable({ what }: { what: string }) {
  return <p role="alert" className="py-6 text-center text-sm text-amber-700">We could not read {what} just now. If this keeps happening, check that the latest database updates have been run.</p>;
}

// ---------------------------------------------------------------------------------------------
// Pets

export function KnownPetsCard({ extras, loading }: { extras: ProfileExtras | null; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pets we know about</CardTitle>
        <CardDescription>
          Pets this customer saved, plus pets we have worked out from their customisations, quiz results and orders. We never add or change pets here.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? <Loading /> : !extras || isUnavailable(extras.pets) ? <Unreadable what="the pets we know about" /> : (
          <>
            {extras.pets.missing.length > 0 && (
              <p role="alert" className="mb-3 text-sm text-amber-700">We could not read {extras.pets.missing.join(' or ')}, so this list may be missing some pets.</p>
            )}
            {extras.pets.items.length === 0 ? <Empty>We do not know of any pets for this customer yet.</Empty> : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {extras.pets.items.map(p => <KnownPetItem key={p.key} pet={p} />)}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function KnownPetItem({ pet }: { pet: KnownPet }) {
  const detail = [animalWord(pet.animal), pet.breed?.name, pet.coat].filter(Boolean).join(' · ');
  return (
    <div className="rounded-lg border p-4">
      {pet.photos.length > 0 ? (
        <div className="mb-3 flex gap-2">
          {pet.photos.map(ph => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={ph.url} src={shrink(ph.url)} alt={ph.kind === 'own' ? `${pet.name}, photo from the customer` : `${pet.name}, Pawtrait`} loading="lazy"
              className={`h-20 w-20 rounded object-cover bg-gray-100 ${ph.kind === 'own' ? 'ring-2 ring-purple-200' : ''}`} />
          ))}
        </div>
      ) : (
        <p className="mb-3 text-xs text-gray-500">No photos on record</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium text-gray-900">{pet.name}</h3>
        <Badge variant={pet.saved ? 'default' : 'secondary'}>{pet.saved ? 'Saved' : 'Worked out from their activity'}</Badge>
      </div>
      {detail && <p className="text-sm text-gray-600">{detail}</p>}
      {pet.sources.length > 0 && <p className="mt-1 text-sm text-gray-600">{pet.sources.join(' · ')}</p>}
      {pet.pawsonality && (
        <p className="mt-1 text-sm text-gray-700">
          Pawsonality: <span className="font-medium">{pet.pawsonality.name ? `${pet.pawsonality.name} (${pet.pawsonality.code})` : pet.pawsonality.code}</span>{' '}
          <Link href={pet.pawsonality.link} target="_blank" className="text-purple-700 underline">See quiz result</Link>
        </p>
      )}
      {(pet.firstSeen || pet.lastSeen) && (
        <p className="mt-1 text-xs text-gray-500">First seen {date(pet.firstSeen)}{pet.lastSeen && pet.lastSeen !== pet.firstSeen ? ` · last seen ${date(pet.lastSeen)}` : ''}</p>
      )}
    </div>
  );
}


// ---------------------------------------------------------------------------------------------
// Quiz tab

export function QuizTab({ extras, loading }: { extras: ProfileExtras | null; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quiz results</CardTitle>
        <CardDescription>Every quiz this customer has taken, newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? <Loading /> : !extras || isUnavailable(extras.quizResults) ? <Unreadable what="the quiz results" /> : extras.quizResults.items.length === 0 ? (
          <Empty>No quiz results found for this customer. We match by their account and email address, so a quiz taken with a different email will not show here.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-gray-500">
                <tr><th className="py-2 pr-3">Picture</th><th className="pr-3">Pet</th><th className="pr-3">Breed</th><th className="pr-3">Result</th><th className="pr-3">Date</th><th className="pr-3">Shared</th><th className="pr-3">Bought after</th><th /></tr>
              </thead>
              <tbody>
                {extras.quizResults.items.map(r => (
                  <tr key={r.id} className="border-b last:border-0 align-middle">
                    <td className="py-2 pr-3">
                      {r.photoUrl
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={r.photoUrl} alt="" loading="lazy" className="h-12 w-12 rounded object-cover bg-gray-100" />
                        : <span className="text-xs text-gray-400">None</span>}
                    </td>
                    <td className="pr-3"><span className="font-medium">{r.petName}</span>{r.animal && <span className="text-gray-500"> · {animalWord(r.animal)}</span>}</td>
                    <td className="pr-3">{r.breed ?? 'Not given'}</td>
                    <td className="pr-3">{r.typeName ? `${r.typeName} (${r.typeCode})` : r.typeCode ?? ''}{r.quiz && r.quiz !== 'pawsonality' ? <span className="text-gray-500"> · {words(r.quiz)} quiz</span> : null}</td>
                    <td className="pr-3 whitespace-nowrap">{date(r.completedAt)}</td>
                    <td className="pr-3">{r.shared ? `Yes${r.platform ? `, ${words(r.platform)}` : ''}` : 'No'}</td>
                    <td className="pr-3">{r.converted ? 'Yes' : 'No'}</td>
                    <td>{r.link && <Link href={r.link} target="_blank" className="text-purple-700 underline">See quiz result</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Emails tab

const STATUS_WORDS: Record<string, string> = { pending: 'Waiting to send', processing: 'Sending', sent: 'Sent', failed: 'Failed', cancelled: 'Cancelled' };
const OFFER_STATUS_WORDS: Record<string, string> = { queued: 'Waiting', generating: 'Being painted', ready: 'Ready to check', approved: 'Approved', sent: 'Sent', skipped: 'Skipped', failed: 'Failed' };

export function EmailsTab({ extras, loading }: { extras: ProfileExtras | null; loading: boolean }) {
  if (loading) return <Card><CardContent><Loading /></CardContent></Card>;
  if (!extras) return <Card><CardContent><Unreadable what="the emails" /></CardContent></Card>;
  const { sent, previews, offers, consent } = extras.emails;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Sent emails</CardTitle>
          <CardDescription>The latest 200 emails we have sent or tried to send to this customer. Opens are only known when the person's email app allows it.</CardDescription>
        </CardHeader>
        <CardContent>
          {isUnavailable(sent) ? <Unreadable what="the sent emails" /> : sent.items.length === 0 ? <Empty>No emails have been sent to this customer yet.</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Date</th><th className="pr-3">Email</th><th className="pr-3">Subject</th><th className="pr-3">Status</th><th>Opened</th></tr></thead>
                <tbody>
                  {sent.items.map(m => (
                    <tr key={m.id} className="border-b last:border-0 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">{date(m.date)}</td>
                      <td className="pr-3">{m.templateName}{m.category && <span className="block text-xs text-gray-500">{m.category}</span>}</td>
                      <td className="pr-3">{m.subject ?? <span className="text-gray-400">No subject</span>}</td>
                      <td className="pr-3">
                        {STATUS_WORDS[m.status] ?? m.status}
                        {m.status === 'failed' && m.error && <span className="block text-xs text-red-600">{m.error}</span>}
                      </td>
                      <td>{m.clicked ? 'Clicked a link' : m.opened ? `Yes${m.openedAt ? `, ${date(m.openedAt)}` : ''}` : sent.opensKnown ? 'No' : 'Not known'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Previews and offers</CardTitle>
          <CardDescription>Previews they asked us to email, and the offers Pawcasso painted from a photo they kept.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <h4 className="mb-2 text-sm font-medium">Previews they asked us to email</h4>
            {isUnavailable(previews) ? <Unreadable what="the preview emails" /> : previews.items.length === 0 ? <Empty>They have not asked for a preview by email.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Picture</th><th className="pr-3">Times sent</th><th className="pr-3">Last sent</th><th className="pr-3">Opened</th><th>Ticked for marketing</th></tr></thead>
                  <tbody>
                    {previews.items.map(p => (
                      <tr key={p.id} className="border-b last:border-0 align-middle">
                        <td className="py-2 pr-3">
                          {p.pictureUrl
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={shrink(p.pictureUrl, 160)} alt={p.petName ? `${p.petName}, preview` : 'Preview'} loading="lazy" className="h-12 w-12 rounded object-cover bg-gray-100" />
                            : <span className="text-xs text-gray-400">None</span>}
                        </td>
                        <td className="pr-3">{p.sendCount}</td>
                        <td className="pr-3 whitespace-nowrap">{date(p.lastSentAt) || 'Not yet'}</td>
                        <td className="pr-3">{p.openCount > 0 ? `${p.openCount} time${p.openCount === 1 ? '' : 's'}${p.openedAt ? `, first ${date(p.openedAt)}` : ''}` : 'No'}</td>
                        <td>{p.marketingTicked ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div>
            <h4 className="mb-2 text-sm font-medium">Offers</h4>
            {isUnavailable(offers) ? <Unreadable what="the offers" /> : offers.items.length === 0 ? <Empty>No offers have been made to this customer.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Offer</th><th className="pr-3">Status</th><th className="pr-3">Sent</th><th className="pr-3">Opened</th><th>Clicked</th></tr></thead>
                  <tbody>
                    {offers.items.map(o => (
                      <tr key={o.id} className="border-b last:border-0 align-top">
                        <td className="py-2 pr-3">{o.campaign ? `${o.label}: ${o.campaign}` : o.label}</td>
                        <td className="pr-3">
                          {OFFER_STATUS_WORDS[o.status] ?? o.status}
                          {o.reason && <span className="block text-xs text-gray-600">{o.status === 'skipped' ? 'Skipped because: ' : ''}{o.reason}</span>}
                        </td>
                        <td className="pr-3 whitespace-nowrap">{date(o.sentAt) || 'Not sent'}</td>
                        <td className="pr-3">{o.openedAt ? date(o.openedAt) : 'No'}</td>
                        <td>{o.clickedAt ? date(o.clickedAt) : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Marketing consent</CardTitle>
          <CardDescription>What this customer has agreed to, and every change since.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isUnavailable(consent) ? <Unreadable what="the marketing choices" /> : (
            <>
              {consent.current.length === 0 ? <Empty>We have never asked this customer about marketing email, so we do not send any.</Empty> : consent.current.map((c: any) => (
                <div key={c.email} className="rounded-lg bg-gray-50 p-3 text-sm">
                  <p className="font-medium">{c.status === 'subscribed' ? 'Subscribed to marketing email' : 'Unsubscribed from marketing email'}</p>
                  {c.status === 'subscribed' ? (
                    <>
                      <p className="text-gray-600">{c.basis ? BASIS_WORDS[c.basis as 'soft_opt_in' | 'consent'] : 'Said yes'}{c.consented_at ? ` · ${date(c.consented_at)}` : ''}{c.consent_source ? ` · ${words(c.consent_source)}` : ''}</p>
                      {c.topics && <p className="text-gray-600">{[c.topics.new_designs && 'New designs', c.topics.pet_days && 'Birthday and star-sign treats', c.topics.offers && 'Offers and news'].filter(Boolean).join(', ') || 'No topics switched on'}</p>}
                    </>
                  ) : (
                    <p className="text-gray-600">{date(c.unsubscribed_at)}{c.unsubscribe_source ? ` · ${words(c.unsubscribe_source)}` : ''}</p>
                  )}
                </div>
              ))}
              <div>
                <h4 className="mb-2 text-sm font-medium">History</h4>
                {consent.history.length === 0 ? <Empty>No marketing choices have been recorded yet.</Empty> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Date</th><th className="pr-3">What happened</th><th className="pr-3">Where</th><th>The words they saw</th></tr></thead>
                      <tbody>
                        {consent.history.map((h: any) => (
                          <tr key={h.id} className="border-b last:border-0 align-top">
                            <td className="py-2 pr-3 whitespace-nowrap">{date(h.created_at)}</td>
                            <td className="pr-3">
                              {h.action === 'subscribed' ? 'Said yes' : h.action === 'unsubscribed' ? 'Unsubscribed' : h.action === 'topics_changed' ? 'Changed what they get' : h.action === 'declined' ? 'Said no thanks at checkout' : words(h.action)}
                              {h.basis && <span className="block text-xs text-gray-500">{BASIS_WORDS[h.basis as 'soft_opt_in' | 'consent'] ?? words(h.basis)}</span>}
                            </td>
                            <td className="pr-3">{words(h.source) || 'Not recorded'}</td>
                            <td className="text-gray-600">{h.wording ?? ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
