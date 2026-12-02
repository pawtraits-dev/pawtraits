import { NextRequest, NextResponse } from 'next/server';
import { redemptionToRecord } from '@/lib/commissions/credit-balance';
import { createPaymentIntent } from '@/lib/stripe-server';
import { getSupabaseClient } from '@/lib/supabase-client';
import { checkoutValidation } from '@/lib/checkout-validation';
import { QR_ATTRIBUTION_COOKIE, VISITOR_COOKIE, decodeAttribution, validVisitorId } from '@/lib/qr/attribution';
import { CONSENT_COOKIE, parseConsent } from '@/lib/tracking/consent';
import { metaClientFromRequest } from '@/lib/tracking/meta-request';
import { serviceClient } from '@/lib/qr/server';
import { isStallProductId, stallSizeFromProductId } from '@/lib/cart/items';
import { getStallOffer } from '@/lib/stall/offer';
import { getMultibuyConfig, getMultibuyPrintMedia } from '@/lib/app-settings';
import { multibuyCeilingPence } from '@/lib/stall/multibuy';
import { runPriceCheck, invalidCartLine, recordedDiscounts } from '@/lib/checkout/price-check';
import { framedLineProblem } from '@/lib/frames/server';

interface CreatePaymentIntentRequest {
  amount: number; // in pence
  currency?: string;
  customerEmail: string; // Will be client email for partner-client orders
  customerName: string;  // Will be client name for partner-client orders
  // Optional: who actually placed the order (partner email when different from customer)
  placedByEmail?: string;
  userType?: 'customer' | 'partner'; // User type of person placing order
  shippingAddress: {
    firstName: string;
    lastName: string;
    address: string; // Keep for backward compatibility
    addressLine1?: string; // New field
    addressLine2?: string; // New field
    city: string;
    postcode: string;
    country: string;
    businessName?: string;
    isForClient?: boolean;
    clientName?: string;
    clientEmail?: string;
  };
  cartItems: Array<{
    productId: string;
    imageId: string;
    imageTitle: string;
    quantity: number;
    unitPrice: number;
    originalPrice?: number; // For partner discounts
    // Enhanced Gelato data for order fulfillment
    gelatoProductUid?: string;
    printSpecs?: {
      width_cm: number;
      height_cm: number;
      medium: string;
      format: string;
    };
  }>;
  referralCode?: string;
  referralDiscount?: number; // Discount amount in pence
  stallMultibuy?: number; // Multi-buy saving the browser took off, in pence, 0 or missing when it used a referral or partner discount instead (only used to decide what is recorded; the charge is checked against the server's own figure)
  rewardRedemption?: number; // Reward amount redeemed in pence
  // Shipping option data
  shippingOption?: {
    uid: string;
    name: string;
    price: number; // in minor units (pence)
    currency: string;
    delivery_estimate?: string;
  };
  // Partner-specific fields
  isPartnerOrder?: boolean;
  partnerDiscount?: number; // in pence
  clientInfo?: {
    name: string;
    email: string;
  };
  // Guest checkout extras
  customerPhone?: string;
  marketingOptIn?: boolean;   // old checkout (explicit tick): still honoured by the webhook for payments already in flight
  marketingOptOut?: boolean;  // "No thanks, just my order emails"; absent = an old checkout, so nothing is decided
  marketingWords?: string;    // the version of the checkout wording the page showed (CHECKOUT_CONSENT_VERSION); absent = the old words
  digitalOnly?: boolean;
}

export async function POST(request: NextRequest) {
  try {
    const body: CreatePaymentIntentRequest = await request.json();
    
    // Enhanced validation with detailed error messages
    const validationErrors: string[] = [];
    
    if (!body.amount || body.amount <= 0) {
      validationErrors.push(`amount (${body.amount})`);
    }
    
    if (!body.customerEmail || body.customerEmail.trim() === '') {
      validationErrors.push(`customerEmail (${body.customerEmail})`);
    }
    
    if (!body.customerName || body.customerName.trim() === '') {
      validationErrors.push(`customerName (${body.customerName})`);
    }
    
    if (validationErrors.length > 0) {
      console.error('PaymentIntent validation failed:', {
        receivedData: {
          amount: body.amount,
          hasCustomerEmail: !!body.customerEmail,
          hasCustomerName: !!body.customerName,
          cartItemsLength: body.cartItems?.length,
          shippingCountry: body.shippingAddress?.country   // the address itself can hold a client's email, so it is not logged
        },
        validationErrors
      });
      
      return NextResponse.json(
        { 
          error: 'Missing or invalid required fields', 
          details: `Invalid fields: ${validationErrors.join(', ')}`,
          debug: {
            amount: body.amount,
            customerEmail: body.customerEmail || '(empty)',
            customerName: body.customerName || '(empty)'
          }
        },
        { status: 400 }
      );
    }

    // Basket lines must be whole, positive quantities at non-negative prices
    const badLine = invalidCartLine(body.cartItems);
    if (badLine) {
      return NextResponse.json({ error: 'There is a problem with your basket. Please go back to your basket and try again.', code: 'INVALID_BASKET', details: badLine }, { status: 400 });
    }

    // Framed cards are prints or downloads (no mugs or phone cases), whatever the browser's basket says
    const framedProblem = await framedLineProblem(serviceClient() as any, body.cartItems.map(i => ({ imageId: i.imageId, productId: i.productId, product: (i as any).product })));
    if (framedProblem) {
      return NextResponse.json({ error: `${framedProblem} Please remove it from your basket to continue.`, code: 'FRAMED_PRINTS_ONLY' }, { status: 400 });
    }

    // Determine order type using the validation service
    const orderType = checkoutValidation.getOrderType(
      body.userType || 'customer', 
      body.shippingAddress.isForClient || false
    );

    // Create unified metadata structure
    const metadata: Record<string, string> = {
      // Core customer information (client email for partner-client orders)
      customerEmail: body.customerEmail,
      customerName: body.customerName,
      
      // Order attribution
      orderType: orderType,
      placedByEmail: body.placedByEmail || body.customerEmail, // Who actually placed the order
      
      // Cart info
      cartItemCount: body.cartItems?.length.toString() || '0',
    };

    // Add shipping address to metadata
    if (body.shippingAddress) {
      metadata.shippingFirstName = body.shippingAddress.firstName;
      metadata.shippingLastName = body.shippingAddress.lastName;
      
      // Use new address lines if available, fallback to old address field
      if (body.shippingAddress.addressLine1) {
        metadata.shippingAddressLine1 = body.shippingAddress.addressLine1;
        if (body.shippingAddress.addressLine2) {
          metadata.shippingAddressLine2 = body.shippingAddress.addressLine2;
        }
        // Also populate old field for backward compatibility
        const combinedAddress = body.shippingAddress.addressLine2 
          ? `${body.shippingAddress.addressLine1}, ${body.shippingAddress.addressLine2}`
          : body.shippingAddress.addressLine1;
        metadata.shippingAddress = combinedAddress;
      } else {
        // Fallback to old single address field
        metadata.shippingAddress = body.shippingAddress.address;
      }
      
      metadata.shippingCity = body.shippingAddress.city;
      metadata.shippingPostcode = body.shippingAddress.postcode;
      metadata.shippingCountry = body.shippingAddress.country;
    }

    // Add shipping option data to metadata
    if (body.shippingOption) {
      metadata.shippingMethodUid = String((body.shippingOption as any).uid || (body.shippingOption as any).id || '');
      metadata.shippingMethodName = body.shippingOption.name.substring(0, 50);
      metadata.shippingCost = body.shippingOption.price.toString();
      metadata.shippingCurrency = body.shippingOption.currency;
      if (body.shippingOption.delivery_estimate) {
        metadata.shippingDeliveryEstimate = body.shippingOption.delivery_estimate;
      }
    }

    // A referral code must be text. Anything else is dropped here: a number or boolean used to make the
    // server price check throw, which skipped the check altogether.
    if (body.referralCode != null && typeof body.referralCode !== 'string') body.referralCode = undefined;

    // The referral code and discount are recorded after the price check below, from what the server confirmed
    // (a signed-in new customer, or a partner code), never from the figure the browser sent.

    // Sticker QR attribution (point-of-sale location) — read from the signed cookie set by /s/*
    const qrAttribution = decodeAttribution(request.cookies.get(QR_ATTRIBUTION_COOKIE)?.value);
    if (qrAttribution) {
      metadata.qrScanId = qrAttribution.scanId;
      if (qrAttribution.locationId) metadata.posLocationId = qrAttribution.locationId;
      console.log('🏷️ QR attribution attached:', { scanId: qrAttribution.scanId, locationId: qrAttribution.locationId });
    }

    // Add reward redemption if provided (customer orders only)
    if (body.rewardRedemption && body.rewardRedemption > 0 && orderType === 'customer') {
      metadata.rewardRedemption = body.rewardRedemption.toString();
      console.log(`💰 Customer reward redemption: ${body.rewardRedemption} pence`);
    }

    // Add partner-specific metadata
    if (orderType.startsWith('partner')) {
      metadata.isPartnerOrder = 'true';
      
      if (body.partnerDiscount) {
        metadata.partnerDiscount = body.partnerDiscount.toString();
      }
      
      if (body.shippingAddress.businessName) {
        metadata.businessName = body.shippingAddress.businessName;
      }
      
      // Partner-client order specific metadata
      if (orderType === 'partner_for_client') {
        metadata.isForClient = 'true';
        metadata.clientName = body.shippingAddress.clientName || body.customerName;
        metadata.clientEmail = body.shippingAddress.clientEmail || body.customerEmail;
        // Partner who placed the order
        metadata.partnerEmail = body.placedByEmail || '';
      }
    }

    // Add cart items to metadata (first 3 items only due to Stripe metadata limits)
    if (body.cartItems && body.cartItems.length > 0) {
      body.cartItems.slice(0, 3).forEach((item, index) => {
        metadata[`item${index + 1}_id`] = item.imageId;
        metadata[`item${index + 1}_product_id`] = item.productId; // Database UUID for order_items
        metadata[`item${index + 1}_title`] = item.imageTitle.substring(0, 50); // Truncate to avoid metadata limit
        metadata[`item${index + 1}_qty`] = item.quantity.toString();
        metadata[`item${index + 1}_unit_price`] = item.unitPrice.toString(); // Store unit price
        // Store original price for discount calculations
        if (item.originalPrice) {
          metadata[`item${index + 1}_original_price`] = item.originalPrice.toString();
        }
        // Enhanced Gelato data for fulfillment
        if (item.gelatoProductUid) {
          metadata[`item${index + 1}_gelato_uid`] = item.gelatoProductUid.substring(0, 100);
        }
        if (item.printSpecs) {
          metadata[`item${index + 1}_width`] = item.printSpecs.width_cm.toString();
          metadata[`item${index + 1}_height`] = item.printSpecs.height_cm.toString();
          metadata[`item${index + 1}_medium`] = item.printSpecs.medium.substring(0, 30);
          metadata[`item${index + 1}_format`] = item.printSpecs.format.substring(0, 30);
        }
      });
    }

    // Stall "take it home now" prints: only after a fresh stall-sticker scan, one each, at the
    // admin-set stall price (never the browser's price)
    const stallItems = (body.cartItems || []).filter(i => isStallProductId(i.productId));
    for (const item of stallItems) {
      const offer = await getStallOffer(request, item.imageId, stallSizeFromProductId(item.productId), { strictSize: true });
      if (!offer.available) {
        return NextResponse.json({ error: 'Take-home prints can only be paid for at the stall, after scanning the sticker on the back. Please remove it from your basket to continue.', code: 'STALL_ITEM_UNAVAILABLE' }, { status: 400 });
      }
      if (stallSizeFromProductId(item.productId) !== offer.size || item.quantity !== 1 || item.unitPrice !== offer.pricePence) {
        return NextResponse.json({ error: 'The price of a take-home print has changed — please remove it from your basket and add it again.', code: 'STALL_ITEM_STALE' }, { status: 409 });
      }
    }
    if (stallItems.length) metadata.salesChannel = 'stall_online_payment';
    // Verified above: each stall line is quantity 1 at the stall offer price
    const stallTotal = stallItems.reduce((sum, i) => sum + i.unitPrice, 0);
    // Multi-buy saving: the server's own figure from the settings and from products it loads itself (the browser's is never trusted).
    // Stall prints and online made-to-order prints count together; runPriceCheck does the counting.
    const { pctTiers: multibuyPct, capPence: multibuyCapPence } = await getMultibuyConfig();
    const printMedia = await getMultibuyPrintMedia();

    if (body.customerPhone) metadata.customerPhone = String(body.customerPhone).slice(0, 30);
    if (body.marketingOptIn) metadata.marketingOptIn = 'true';
    if (typeof body.marketingOptOut === 'boolean') metadata.marketingOptOut = body.marketingOptOut ? 'true' : 'false';   // acted on by the webhook after payment
    if (typeof body.marketingWords === 'string' && /^[0-9a-z-]{1,40}$/i.test(body.marketingWords)) metadata.marketingWords = body.marketingWords;   // which words the buyer saw (recorded by the webhook)

    // Server-side price check: the browser sends the amount, so compare it with catalogue
    // prices, delivery and only the discounts the server can confirm (lib/checkout/price-check.ts).
    //   suspicious (under half) → refused; low → order held for review, not printed.
    // PRICE_CHECK_MODE=log restores the old behaviour (nothing refused, only "suspicious" held).
    const priceCheck = await runPriceCheck({
      amount: body.amount,
      currency: body.currency,
      customerEmail: body.customerEmail,
      cartItems: body.cartItems,
      shippingCountry: body.shippingAddress?.country,
      clientShippingPrice: body.shippingOption?.price,
      referralCode: orderType === 'customer' ? body.referralCode : undefined,
      rewardRedemption: body.rewardRedemption,
      orderType,
      stallTotal,
      multibuyPct,
      multibuyCapPence,
      printMedia,
    });
    const enforcePriceCheck = process.env.PRICE_CHECK_MODE !== 'log';
    metadata.priceCheck = priceCheck.status;
    // What to record is what the BROWSER applied (the order, the email and the referral link must match what the customer paid),
    // never more than the server's own figure for it. The server's choice only settles a browser claiming both
    // (recordedDiscounts, lib/checkout/price-check.ts). When the check could not run, the multi-buy is the browser's claim capped at
    // the top percentage of the goods it states (and the limit), and no referral is confirmed.
    const statedGoods = (body.cartItems || []).reduce((sum, i) => sum + (Number(i.unitPrice) || 0) * (Number(i.quantity) || 0), 0);
    const browserMultibuy = Math.max(0, Math.round(Number(body.stallMultibuy) || 0));
    const unchecked = priceCheck.status === 'unchecked';
    const recorded = unchecked
      ? { multibuyPence: Math.min(multibuyCeilingPence(multibuyPct, multibuyCapPence, statedGoods), browserMultibuy), useReferral: false, referralPence: 0 }
      : recordedDiscounts({
          browserMultibuy,
          browserReferral: orderType === 'customer' && body.referralCode ? body.referralDiscount : 0,
          serverChoice: priceCheck.multibuy > 0 ? 'multibuy' : priceCheck.referral.applied && priceCheck.referral.discount > 0 ? 'referral' : 'none',
          multibuyCandidate: priceCheck.multibuyCandidate,
          referralCandidate: priceCheck.referralCandidate,
        });
    if (recorded.multibuyPence > 0) metadata.stallMultibuy = String(recorded.multibuyPence);
    else delete metadata.stallMultibuy;
    // Record only a referral the server confirmed AND the browser actually applied: the server's own figure, capped
    // at what the browser took off. The amount charged is not changed here.
    if (recorded.useReferral && body.referralCode) {
      metadata.referralCode = body.referralCode.toUpperCase();
      metadata.referralDiscount = String(recorded.referralPence);
      // Link at purchase goes to exactly the owner the server confirmed (customer codes only)
      if (priceCheck.referralCandidate.ownerCustomerId) metadata.referralOwnerId = priceCheck.referralCandidate.ownerCustomerId;
    } else {
      delete metadata.referralCode;
      delete metadata.referralDiscount;
      delete metadata.referralOwnerId;
    }
    // The check could not run, so the claim is neither confirmed nor refused: keep it visible for the admin
    // (stored on the order by the webhook, shown on the held order and counted on Customer Referrals).
    delete metadata.referralUnconfirmed;
    delete metadata.referralUnconfirmedDiscount;
    if (priceCheck.status === 'unchecked' && orderType === 'customer' && body.referralCode && Number(body.referralDiscount) > 0) {
      metadata.referralUnconfirmed = String(body.referralCode).toUpperCase().slice(0, 40);
      metadata.referralUnconfirmedDiscount = String(Math.round(Number(body.referralDiscount)));
    }
    // Record only the credit the server confirmed this customer holds, not what the browser claimed
    // (lib/commissions/credit-balance.ts). The amount charged is not changed here.
    if (metadata.rewardRedemption) {
      const confirmed = redemptionToRecord(body.rewardRedemption, priceCheck);
      if (confirmed > 0) metadata.rewardRedemption = confirmed.toString();
      else delete metadata.rewardRedemption;
    }
    if (priceCheck.status !== 'ok') {
      console.warn('💷 Price check', priceCheck.status, {
        amount: body.amount, required: priceCheck.required, floor: priceCheck.floor, shipping: priceCheck.shipping,
        discountRate: priceCheck.discountRate, rewardsAllowed: priceCheck.rewardsAllowed, reason: priceCheck.reason, enforce: enforcePriceCheck,
      });
    }
    if (enforcePriceCheck && priceCheck.status === 'suspicious') {
      return NextResponse.json(
        { error: 'The price of something in your basket has changed. Please go back to your basket, check it, and try again.', code: 'PRICE_CHECK_FAILED' },
        { status: 409 }
      );
    }
    if (priceCheck.status === 'suspicious' || (enforcePriceCheck && priceCheck.status === 'low')) {
      metadata.priceHold = 'true';
    }
    // 'unchecked' = the server could not check this payment at all (a database error, or input that broke the check).
    // Credit cannot be confirmed, so a payment that spends credit is refused and the customer asked to try again;
    // any other unchecked payment is taken but held for a look before anything is printed, like a 'low' one.
    if (priceCheck.status === 'unchecked') {
      if (body.rewardRedemption && body.rewardRedemption > 0) {
        return NextResponse.json(
          { error: 'We could not check your credit just now. Please try again in a moment.', code: 'PRICE_CHECK_UNAVAILABLE' },
          { status: 503 }
        );
      }
      if (enforcePriceCheck) metadata.priceHold = 'true';
    }

    // Create PaymentIntent
    const paymentIntent = await createPaymentIntent({
      amount: body.amount,
      currency: body.currency || 'gbp',
      customerEmail: body.customerEmail,
      metadata,
      automaticPaymentMethods: true,
    });

    // Log payment intent creation for debugging
    console.log('PaymentIntent created:', {
      id: paymentIntent.id,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
      status: paymentIntent.status,
    });

    // Server-side basket snapshot: the webhook builds order_items from this (all items,
    // not just the 3 that fit in Stripe metadata) and uses the consent/client info for ads
    try {
      const consent = parseConsent(request.cookies.get(CONSENT_COOKIE)?.value);
      await serviceClient().from('pending_checkouts').upsert({
        payment_intent_id: paymentIntent.id,
        customer_email: body.customerEmail.toLowerCase(),
        cart: (body.cartItems || []).map(i => ({
          productId: i.productId, imageId: i.imageId, imageTitle: i.imageTitle,
          quantity: i.quantity, unitPrice: i.unitPrice, originalPrice: i.originalPrice,
        })),
        fulfillment: stallItems.length && stallItems.length === (body.cartItems || []).length ? 'collect'
          : stallItems.length && body.digitalOnly ? 'collect'
          : body.digitalOnly ? 'digital' : 'ship',
        guest_session_id: validVisitorId(request.cookies.get(VISITOR_COOKIE)?.value),
        consent,
        client: metaClientFromRequest(request),
      }, { onConflict: 'payment_intent_id' });
    } catch (snapshotError) {
      console.error('⚠️ Failed to store basket snapshot (webhook will fall back to metadata):', snapshotError);
    }

    return NextResponse.json({
      success: true,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
    });

  } catch (error) {
    console.error('Error creating PaymentIntent:', error);
    
    // Handle Stripe-specific errors
    if (error && typeof error === 'object' && 'type' in error) {
      const stripeError = error as any;
      return NextResponse.json(
        { 
          error: 'Payment setup failed', 
          details: stripeError.message || 'Unknown Stripe error',
          type: stripeError.type || 'api_error'
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: 'Failed to create payment intent', details: 'Internal server error' },
      { status: 500 }
    );
  }
}

// GET endpoint to retrieve a payment intent
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const paymentIntentId = searchParams.get('payment_intent_id');

    if (!paymentIntentId) {
      return NextResponse.json(
        { error: 'Payment intent ID is required' },
        { status: 400 }
      );
    }

    // Get auth token to verify user
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authorization required' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    
    // Verify the user is authenticated
    const supabase = getSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    
    if (authError || !user) {
      return NextResponse.json(
        { error: 'Invalid authentication' },
        { status: 401 }
      );
    }

    // Import stripe-server functions for retrieving payment intent
    const { retrievePaymentIntent } = await import('@/lib/stripe-server');
    const paymentIntent = await retrievePaymentIntent(paymentIntentId);

    // Only return payment intent if it belongs to the authenticated user
    const customerEmail = paymentIntent.metadata?.customerEmail;
    if (customerEmail !== user.email) {
      return NextResponse.json(
        { error: 'Payment intent not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      id: paymentIntent.id,
      status: paymentIntent.status,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
      metadata: paymentIntent.metadata,
      created: paymentIntent.created,
    });

  } catch (error) {
    console.error('Error retrieving PaymentIntent:', error);
    return NextResponse.json(
      { error: 'Failed to retrieve payment intent' },
      { status: 500 }
    );
  }
}
