package com.skillbridge.service.impl;

import com.skillbridge.service.FcmTokenService;

/**
 * FCM push notifications were removed from this build (see
 * {@code FirebaseConfig}). This implementation is a no-op so the
 * interface can still be wired with {@code @Service} if anything
 * downstream references it; methods on {@link FcmTokenService} no
 * longer exist.
 */
public class FcmTokenServiceImpl implements FcmTokenService {
}
