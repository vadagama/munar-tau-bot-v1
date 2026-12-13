// Wails 3.1.0 starts Go when its app delegate creates the window.
// With UIScene, wait until UIKit supplies the actual window scene.
@interface MunarSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation MunarSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)options {
    WailsAppDelegate *delegate = (WailsAppDelegate *)UIApplication.sharedApplication.delegate;
    if (delegate.window) {
        delegate.window.windowScene = (UIWindowScene *)scene;
    } else {
        [delegate startInScene:(UIWindowScene *)scene];
    }
    self.window = delegate.window;
    [self.window makeKeyAndVisible];
}
@end
