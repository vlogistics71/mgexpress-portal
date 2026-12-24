import portal from "./contractor-portal.js";
// Custom path plus a path check prevent bypassing this rate-limited route through a default function URL.
export const config = { path: "/api/contractor-auth", method: "POST", rateLimit: { windowLimit: 15, windowSize: 60, aggregateBy: ["ip", "domain"] } };
export default async function(request, context) {
 const url=new URL(request.url);
 if(url.pathname!=="/api/contractor-auth"||request.method!=="POST")return new Response(JSON.stringify({error:"Not found."}),{status:404,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
 if(typeof context?.waitUntil!=="function")return new Response(JSON.stringify({error:"Password service unavailable."}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
 const raw=await request.text();
 const headers=Object.fromEntries(request.headers.entries());headers.host=url.host;
 const result=await portal.passwordHandler({httpMethod:request.method,headers,body:raw},work=>context.waitUntil(Promise.resolve().then(work)));
 return new Response(result.body,{status:result.statusCode,headers:{...result.headers,"Cache-Control":"no-store"}});
}
