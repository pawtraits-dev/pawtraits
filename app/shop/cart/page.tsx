"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Minus, Plus, Trash2, ShoppingCart, ArrowLeft } from "lucide-react"
import Link from "next/link"
import Image from "next/image"
import { useHybridCart } from "@/lib/hybrid-cart-context"
import { formatPrice } from "@/lib/product-types"
import { useUserRouting } from "@/hooks/use-user-routing"
// Removed getSupabaseClient import - using API endpoints for auth checks
import { extractDescriptionTitle } from '@/lib/utils'
import { describeCartItem, isStallProductId, includesFreeDigital, redundantDigitalLines, itemNeedsShipping } from '@/lib/cart/items'
import UserAwareNavigation from '@/components/UserAwareNavigation'
import { CountryProvider } from '@/lib/country-context'
import { shippingSummary } from '@/lib/shipping/rates'
import { useReferralRates } from '@/lib/referrals/use-rates';
import { formatPct, rateFraction } from '@/lib/referrals/rates';
import { MULTIBUY_BIGGER_NOTICE, chooseDiscount, multibuyLineLabel } from '@/lib/stall/multibuy';
import { useStallMultibuy } from '@/lib/stall/use-multibuy';
import MultibuyNote from '@/components/stall/MultibuyNote';

const lifeSavers = { fontFamily: 'var(--font-life-savers), cursive' }

function ShoppingCartPageContent() {
  const rates = useReferralRates()
  const { items, totalItems, totalPrice, updateQuantity, removeFromCart, isGuest, basketNotice, clearBasketNotice } = useHybridCart();
  const { continueShoppingRoute, userProfile } = useUserRouting();
  const multibuy = useStallMultibuy(items);
  const [referralCode, setReferralCode] = useState("")
  const [referralValidation, setReferralValidation] = useState<any>(null)
  const [userEmail, setUserEmail] = useState("")

  // Load user data and referral code from database only
  useEffect(() => {
    const loadUserData = async () => {
      try {
        // Check auth status via API
        const authResponse = await fetch('/api/auth/check', {
          credentials: 'include'
        })

        if (!authResponse.ok) return

        const { isAuthenticated, user } = await authResponse.json()
        if (!isAuthenticated || !user?.email) return

        setUserEmail(user.email)

        // Get customer's referral code from database via API
        const response = await fetch(`/api/customers/referral-code?email=${encodeURIComponent(user.email)}`)
        if (response.ok) {
          const data = await response.json()
          // Use referral_code_used (the code they used to sign up, for discount eligibility)
          if (data.referral_code_used) {
            setReferralCode(data.referral_code_used)
          }
        }
      } catch (error) {
        console.error('Error loading user data:', error)
      }
    }

    loadUserData()
  }, [])

  // Validate referral code when it changes and user email is available
  useEffect(() => {
    if (referralCode && userEmail && totalPrice > 0) {
      validateReferralCode()
    } else {
      setReferralValidation(null)
    }
  }, [referralCode, userEmail, totalPrice])

  const validateReferralCode = async () => {
    if (!referralCode || !userEmail) return

    try {
      const response = await fetch('/api/referrals/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referralCode: referralCode,
          customerEmail: userEmail,
          orderTotal: totalPrice / 100 // Convert to pounds; the referral percentage is taken from the whole goods, as the server does (the multi-buy is not combined with it: chooseDiscount picks the bigger)
        })
      })

      const data = await response.json()
      setReferralValidation(data)
    } catch (error) {
      console.error('Error validating referral:', error)
      setReferralValidation(null)
    }
  }

  const handleUpdateQuantity = async (id: string, newQuantity: number) => {
    try {
      if (newQuantity === 0) {
        await removeFromCart(id);
        return;
      }
      await updateQuantity(id, newQuantity);
    } catch (error) {
      console.error('Error updating cart:', error);
    }
  };

  // Convert pricing from minor units (pence) to major units (pounds) for display
  const subtotal = totalPrice / 100;
  // The multi-buy saving and a referral discount are never combined: the customer gets whichever is bigger (a tie goes to the referral)
  const referralEligible = !!(referralValidation?.valid && referralValidation?.discount?.eligible);
  const referralPct = referralEligible ? (referralValidation?.discount?.percentage > 0 ? referralValidation.discount.percentage : rates.friendPct) : 0;
  const choice = chooseDiscount({
    printsSubtotalPence: multibuy.printsSubtotalPence, goodsSubtotalPence: totalPrice, pctTiers: multibuy.pctTiers,
    printCount: multibuy.printCount, capPence: multibuy.capPence, referralRate: rateFraction(referralPct),
  });
  const discount = choice.referralPence / 100;
  const multibuySaving = choice.multibuyPence / 100;
  // Cart total is subtotal minus the discount applied (shipping calculated at checkout)
  const total = subtotal - multibuySaving - discount;

  if (items.length === 0) {
    return (
      <>
        <UserAwareNavigation />
        <div className="min-h-screen bg-gray-50 py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header */}
          <div className="mb-8">
            <Link href={continueShoppingRoute} className="flex items-center text-gray-600 hover:text-purple-600 mb-4">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Keep exploring
            </Link>
            <h1 className="text-[2rem] leading-tight text-gray-900" style={lifeSavers}>Your basket</h1>
          {basketNotice && (
            <div role="status" className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span>{basketNotice}</span>
              <button onClick={clearBasketNotice} className="font-semibold underline">OK</button>
            </div>
          )}
          </div>

          {/* Empty State */}
          <Card className="text-center py-16 rounded-2xl border border-gray-200 shadow-none">
            <CardContent>
              <div className="w-24 h-24 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6">
                <ShoppingCart className="w-12 h-12 text-gray-400" />
              </div>
              <h2 className="text-2xl font-semibold text-gray-900 mb-2">Your basket is looking a bit lonely!</h2>
              <p className="text-gray-600 mb-8">Let's fill it with some pawsome portraits that your pet will love.</p>
              <Link href={continueShoppingRoute}>
                <Button className="rounded-2xl bg-purple-600 hover:bg-purple-700 text-white px-8 py-3 text-lg font-semibold disabled:bg-purple-300">
                  Explore the gallery
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
      </>
    )
  }

  return (
    <>
      <UserAwareNavigation />
      <div className="min-h-screen bg-gray-50 py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8">
          <Link href={continueShoppingRoute} className="flex items-center text-gray-600 hover:text-purple-600 mb-4">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Keep exploring
          </Link>
          <h1 className="text-[2rem] leading-tight text-gray-900" style={lifeSavers}>Your basket</h1>
          {basketNotice && (
            <div role="status" className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span>{basketNotice}</span>
              <button onClick={clearBasketNotice} className="font-semibold underline">OK</button>
            </div>
          )}
          <p className="text-gray-600 mt-2">
            {items.length} gorgeous item{items.length !== 1 ? "s" : ""} ready for checkout
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Cart Items */}
          <div className="lg:col-span-2 space-y-4">
            {redundantDigitalLines(items as any[]).map((line: any) => (
              <div key={`dup-${line.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900">
                <span>Good news — your print already includes the digital download of this design for free.</span>
                <Button size="sm" variant="outline" onClick={() => removeFromCart(line.id)} className="shrink-0">Remove paid download</Button>
              </div>
            ))}
            {items.map((item) => (
              <Card key={item.id} className="rounded-2xl border border-gray-200 shadow-none">
                <CardContent className="p-4 sm:p-6">
                  {/* Mobile: image + details side by side, price/controls on their own row; desktop: one row */}
                  <div className="flex flex-wrap items-start gap-4 sm:flex-nowrap">
                    {/* Product Image */}
                    <div className="flex-shrink-0">
                      <Image
                        src={item.imageUrl || "/placeholder.svg"}
                        alt={item.imageTitle}
                        width={120}
                        height={120}
                        className="h-20 w-20 rounded-lg object-cover sm:h-[120px] sm:w-[120px]"
                      />
                    </div>

                    {/* Product Details */}
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-1 line-clamp-2">{extractDescriptionTitle(item.imageTitle) || item.imageTitle}</h3>
                      <div className="text-sm text-gray-600 space-y-1">
                        <p>{describeCartItem(item as any)}</p>
                        {includesFreeDigital(item as any) && <p className="text-xs font-medium text-green-700">🎁 + free digital copy</p>}
                      </div>
                    </div>

                    {/* Price and Controls */}
                    <div className="flex w-full items-center justify-between gap-3 border-t pt-3 sm:w-auto sm:flex-col sm:items-end sm:justify-start sm:border-0 sm:pt-0 sm:space-y-4">
                      <p className="text-xl font-bold text-gray-900">
                        {item.pricing && item.pricing.sale_price ?
                          formatPrice(item.pricing.sale_price, item.pricing.currency_code, item.pricing.currency_symbol) :
                          'Price unavailable'
                        }
                      </p>

                      {/* Quantity Controls (a take-home print is the one physical print in their hand) */}
                      {isStallProductId(item.productId) ? (
                        <span className="text-xs text-gray-500">1 · in your hand</span>
                      ) : (item.product as any)?.product_type === 'digital_download' ? null : (
                      <div className="flex items-center space-x-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                          className="w-8 h-8 p-0"
                        >
                          <Minus className="w-4 h-4" />
                        </Button>
                        <span className="w-8 text-center font-medium">{item.quantity}</span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                          className="w-8 h-8 p-0"
                        >
                          <Plus className="w-4 h-4" />
                        </Button>
                      </div>
                      )}

                      {/* Remove Button */}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeFromCart(item.id)}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4 mr-1" />
                        Remove
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

          </div>

          {/* Order Summary */}
          <div className="lg:col-span-1">
            <Card className="sticky top-8 rounded-2xl border border-gray-200 shadow-none">
              <CardHeader>
                <CardTitle>Order summary</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex justify-between">
                  <span className="text-gray-600">Subtotal</span>
                  <span className="font-medium">£{subtotal.toFixed(2)}</span>
                </div>
                
                {multibuySaving > 0 && (
                  <div className="flex justify-between text-green-600">
                    <span>{multibuyLineLabel(multibuy.printCount, multibuy.pctTiers, multibuy.limited)}</span>
                    <span className="font-medium">-£{multibuySaving.toFixed(2)}</span>
                  </div>
                )}

                {/* Referral Discount Section - Only show if discount is eligible */}
                {referralCode && choice.applied === 'referral' && (
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm text-purple-600">
                      <span>Referral Code Applied</span>
                      <span className="font-medium">{referralCode}</span>
                    </div>
                    <div className="flex justify-between text-green-600">
                      <span>Referral Discount ({formatPct(referralValidation?.discount?.percentage > 0 ? referralValidation.discount.percentage : rates.friendPct)})</span>
                      <span className="font-medium">-£{discount.toFixed(2)}</span>
                    </div>
                  </div>
                )}
                
                {choice.applied !== 'referral' && <MultibuyNote message={multibuy.message} />}
                {choice.applied === 'multibuy' && referralEligible && <p role="status" className="text-sm text-gray-700">{MULTIBUY_BIGGER_NOTICE}</p>}

                <Separator />
                <div className="flex justify-between text-lg font-bold">
                  <span>Total</span>
                  <span>£{total.toFixed(2)}</span>
                </div>

                {/* Nothing to post (downloads only): no delivery charge to mention */}
                {items.some((item: any) => itemNeedsShipping(item)) && (
                  <div className="text-sm text-gray-500 text-center">
                    <p>Tracked delivery per order: {shippingSummary()}</p>
                  </div>
                )}

                <Link href="/shop/checkout" className="block">
                  <Button className="w-full rounded-2xl bg-purple-600 hover:bg-purple-700 text-white py-3 text-lg font-semibold disabled:bg-purple-300">
                    Go to checkout
                  </Button>
                </Link>

                <div className="text-center text-sm text-gray-500 mt-4">
                  <p>🔒 Secure checkout powered by Stripe</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
      </div>
    </>
  )
}

export default function ShoppingCartPage() {
  return (
    <CountryProvider>
      <ShoppingCartPageContent />
    </CountryProvider>
  )
}
