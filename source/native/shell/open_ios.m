#import <AuthenticationServices/AuthenticationServices.h>
#import <UIKit/UIKit.h>

extern void finishLogin(char *callback);

@interface LoginPresenter : NSObject <ASWebAuthenticationPresentationContextProviding>
@end
@implementation LoginPresenter
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
    return UIApplication.sharedApplication.delegate.window;
}
@end

void startLogin(const char *raw) {
    NSURL *url = [NSURL URLWithString:[NSString stringWithUTF8String:raw]];
    dispatch_async(dispatch_get_main_queue(), ^{
        static LoginPresenter *presenter;
        static ASWebAuthenticationSession *session;
        if (session) return;
        if (!presenter) presenter = [LoginPresenter new];
        NSString *scheme = NSBundle.mainBundle.bundleIdentifier;
        NSString *cancel = [scheme stringByAppendingString:@"://auth/callback?error=access_denied"];
        session = [[ASWebAuthenticationSession alloc] initWithURL:url callbackURLScheme:scheme
            completionHandler:^(NSURL *result, NSError *error) {
                finishLogin((char *)(result.absoluteString ?: cancel).UTF8String);
                session = nil;
            }];
        session.presentationContextProvider = presenter;
        if (![session start]) {
            session = nil;
            finishLogin((char *)cancel.UTF8String);
        }
    });
}
