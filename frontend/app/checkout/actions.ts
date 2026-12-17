"use server";
import {checkoutDetailsSchema} from "@/lib/checkout-details";
import {saveCheckoutProfile} from "@/lib/server/checkout-profile";
import {redirect} from "next/navigation";
import {z} from "zod";
import {priceBasket} from "@/lib/server/payments/order";
import {newOrderReference,savePendingOrder} from "@/lib/server/payments/order-session";
import {deliveryCoverageHelp,deliveryStates,variantById} from "@/content/commerce";
import {HONEYPOT_FIELD} from "@/lib/enquiry";
import {commerceCall,commerceEnabled,rememberOrderToken} from "@/lib/server/commerce-api";
import {orderHref} from "@/lib/navigation";

/** Customer-facing wording for order-creation failures; the API's own message is used where it is already plain. */
function orderErrorMessage(code:string,message:string){
 if(["insufficient_stock","product_unavailable"].includes(code))return message;
 if(code==="invalid_input")return `Please check your details: ${message}`;
 if(code==="rate_limited")return "Too many orders from this connection. Please try again later.";
 return "Your order could not be placed right now. Your basket has been kept; please try again shortly.";
}
export type CheckoutState={status:"idle"|"invalid"|"error";message?:string;errors?:Record<string,string>;
 /** D-150: no distributor covers this state; the form offers support contact links. Holds the state's label. */
 coverageState?:string};
const schema=checkoutDetailsSchema.extend({
 notes:z.string().trim().max(500,"Use 500 characters or fewer."),
 consent:z.literal("yes","Please agree that we may contact you about this request."),
});
const linesSchema=z.array(z.object({variantId:z.string().refine(id=>!!variantById(id)),quantity:z.number().int().min(1).max(10000)})).min(1).max(5);

/**
 * Checkout details → payment page (D-124). Validates the customer and basket on the server, keeps the pending
 * order in a signed httpOnly cookie (no personal data in URLs), then opens /checkout/pay where the customer
 * chooses card (Paystack) or bank transfer. Shop orders are always paid (D-123).
 */
export async function submitCheckout(_previous:CheckoutState,form:FormData):Promise<CheckoutState>{
 if(String(form.get(HONEYPOT_FIELD)??"")!=="")return {status:"error",message:"Your order could not be started. Please try again."};
 const fields=Object.fromEntries([...form.entries()].filter(([,v])=>typeof v==="string"));
 const details=schema.safeParse(fields);
 if(!details.success)return {status:"invalid",errors:Object.fromEntries(details.error.issues.map(i=>[String(i.path[0]),i.message])),message:"Please check the highlighted fields."};
 let raw:unknown;try{raw=JSON.parse(String(form.get("basket")??""))}catch{return {status:"error",message:"Your basket could not be read. Please return to the shop and try again."}}
 const parsed=linesSchema.safeParse(raw);
 if(!parsed.success||new Set(parsed.data.map(l=>l.variantId)).size!==parsed.data.length)return {status:"error",message:"Your basket is empty or has invalid items. Please review it before continuing."};
 if(priceBasket(parsed.data).unpriced.length>0)return {status:"error",message:"Some items in your basket are no longer sold online. Please review your basket."};
 const c=details.data;
 if(commerceEnabled()){
  // D-144: the order lives in the commerce API, which re-prices it, checks stock and picks the distributor.
  const key=String(form.get("idempotencyKey")??"");
  const result=await commerceCall<{order:{orderNumber:string};accessToken:string}>("/orders",{method:"POST",idempotencyKey:/^[A-Za-z0-9_-]{16,80}$/.test(key)?key:crypto.randomUUID(),body:{
   lines:parsed.data.map(l=>({productId:l.variantId,quantity:l.quantity})),
   contact:{name:c.name,email:c.email,phone:c.phone},
   delivery:{address:c.address,city:c.city,state:c.state,notes:c.notes||undefined},
  }});
  if(!result.ok&&["no_distributor_available","distributor_unavailable"].includes(result.error.code)){
   const label=deliveryStates.find(s=>s.value===c.state)?.label??c.state;
   return {status:"error",message:deliveryCoverageHelp.message.replace("{state}",label),coverageState:label};
  }
  if(!result.ok)return {status:"error",message:orderErrorMessage(result.error.code,result.error.message)};
  await rememberOrderToken(result.data.order.orderNumber,result.data.accessToken);
  await saveCheckoutProfile({name:c.name,email:c.email,phone:c.phone,address:c.address,city:c.city,state:c.state});
  redirect(orderHref(result.data.order.orderNumber));
 }
 await savePendingOrder({orderRef:newOrderReference(),customer:{name:c.name,email:c.email,phone:c.phone,address:c.address,city:c.city,state:c.state,notes:c.notes},lines:parsed.data});
 await saveCheckoutProfile({name:c.name,email:c.email,phone:c.phone,address:c.address,city:c.city,state:c.state});
 redirect("/checkout/pay");
}
