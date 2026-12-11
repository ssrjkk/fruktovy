import { createYooKassaTest } from './yookassa.mjs';
const { YOOKASSA_TEST_SHOP_ID:shopId, YOOKASSA_TEST_SECRET:secret,
 YOOKASSA_TEST_PROOF_ID:proofPaymentId, PORT }=process.env;
try {
 const service=createYooKassaTest({shopId,secret,proofPaymentId,port:Number(PORT || 8789)});
 await service.verifyShop();
 console.log('ЮKassa подтвердила тестовый магазин. Скрипт только прочитал контрольный платёж; новый платёж не создан.');
} catch(err) {
 console.error(err.message);
 process.exitCode=1;
}
