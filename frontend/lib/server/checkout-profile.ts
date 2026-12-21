import "server-only";
import {cookies} from "next/headers";
import {connection} from "next/server";
import {DEMO_COOKIE,parseDemoSession} from "@/lib/account/demo";
import {CHECKOUT_PROFILE_COOKIE,checkoutDetailsSchema,type CheckoutDetails} from "@/lib/checkout-details";
import {readPayload,signPayload} from "@/lib/server/payments/token";
import {paymentTokenSecret} from "@/lib/server/payments/order-session";
import {currentAccount} from "@/lib/server/api";
import {commerceEnabled} from "@/lib/server/commerce-api";
const TTL=8*60*60;
const contactSchema=checkoutDetailsSchema.pick({name:true,email:true,phone:true});
type Contact=Partial<CheckoutDetails>&{email:string};
export type CheckoutIdentity={email:string;details:CheckoutDetails|null;contact:Contact};

/**
 * Contact details of a real signed-in account (D-156): name, email and phone only, each kept only if checkout
 * would accept it. The delivery address is never filled in, because it often differs from the account's.
 */
async function accountContact():Promise<Contact|null>{
 if(!commerceEnabled())return null;
 const result=await currentAccount();if(result.state!=="signed-in")return null;
 const {name,email,phone}=result.account;const contact:Contact={email};
 if(contactSchema.shape.name.safeParse(name).success)contact.name=name.trim();
 if(phone&&contactSchema.shape.phone.safeParse(phone).success)contact.phone=phone.trim();
 return contact;
}

/** Who is checking out: a real account (contact details only, D-156), else the temporary demo session. */
export async function checkoutIdentity():Promise<CheckoutIdentity|null>{
 await connection();
 const contact=await accountContact();
 if(contact)return {email:contact.email,details:null,contact};
 const jar=await cookies();const session=parseDemoSession(jar.get(DEMO_COOKIE)?.value);
 if(!session)return null;
 const saved=readPayload<{owner:string;details:CheckoutDetails}>(paymentTokenSecret(),jar.get(CHECKOUT_PROFILE_COOKIE)?.value);
 const details=saved?.owner===session.email?checkoutDetailsSchema.safeParse(saved.details):null;
 return {email:session.email,details:details?.success?details.data:null,contact:{email:session.email}};
}
export async function saveCheckoutProfile(details:CheckoutDetails){
 const jar=await cookies();const session=parseDemoSession(jar.get(DEMO_COOKIE)?.value);if(!session)return;
 jar.set(CHECKOUT_PROFILE_COOKIE,signPayload(paymentTokenSecret(),{owner:session.email,details},TTL*1000),{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:TTL});
}
