// Only for `scripts/try-ios.sh first`, which loads this into the app in the simulator. No build of the app contains it.
// The app itself only sees that a touch was cancelled. This writes what iOS did with it to Documents/touches.txt.
#import <UIKit/UIKit.h>
#import <objc/runtime.h>

static BOOL touching = NO;

static void say(NSString *text) {
  static NSFileHandle *file;
  static NSDateFormatter *clock;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    NSString *path = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/touches.txt"];
    [NSFileManager.defaultManager createFileAtPath:path contents:nil attributes:nil];
    file = [NSFileHandle fileHandleForWritingAtPath:path];
    clock = [NSDateFormatter new];
    clock.dateFormat = @"HH:mm:ss.SSS";
  });
  NSString *line = [NSString stringWithFormat:@"%@ %@\n", [clock stringFromDate:NSDate.date], text];
  [file writeData:[line dataUsingEncoding:NSUTF8StringEncoding]];
}

static NSString *name(UIGestureRecognizer *recognizer) {
  UIView *view = recognizer.view;
  return [NSString stringWithFormat:@"%@ on %@%@", NSStringFromClass(object_getClass(recognizer)), view ? NSStringFromClass(object_getClass(view)) : @"nothing",
                                    view && !view.window && ![view isKindOfClass:UIWindow.class] ? @" (not on the screen)" : @""];
}

static NSString *caller(void) {
  NSArray<NSString *> *all = NSThread.callStackSymbols;
  return [[all subarrayWithRange:NSMakeRange(2, MIN(all.count - 2, 22))] componentsJoinedByString:@"\n    "];
}

// Gives a class its own version of a method. The block gets the version from before.
static void change(Class type, SEL selector, id (^version)(IMP before)) {
  Method method = class_getInstanceMethod(type, selector);
  if (!type || !method) {
    say([NSString stringWithFormat:@"%@ has no %@", type, NSStringFromSelector(selector)]);
    return;
  }
  IMP before = method_getImplementation(method);
  class_replaceMethod(type, selector, imp_implementationWithBlock(version(before)), method_getTypeEncoding(method));
}

static void listen(void) {
  change(UIWindow.class, @selector(sendEvent:), ^id(IMP before) {
    return ^(UIWindow *window, UIEvent *event) {
      if (event.type == UIEventTypeTouches) {
        touching = YES;
        for (UITouch *touch in event.allTouches) {
          NSString *phase = @{@(UITouchPhaseBegan): @"began", @(UITouchPhaseEnded): @"ended", @(UITouchPhaseCancelled): @"cancelled"}[@(touch.phase)];
          if (phase) say([NSString stringWithFormat:@"iOS: touch %@ on %@%@ at %@", phase, touch.view.class, touch.view.window ? @"" : @" (not on the screen)", NSStringFromCGPoint([touch locationInView:nil])]);
        }
      }
      ((void (*)(id, SEL, UIEvent *))before)(window, @selector(sendEvent:), event);
      if (event.type == UIEventTypeTouches)
        for (UITouch *touch in event.allTouches)
          if (touch.phase == UITouchPhaseBegan)
            for (UIGestureRecognizer *recognizer in touch.gestureRecognizers) say([@"  goes to " stringByAppendingString:name(recognizer)]);
    };
  });
  change(UIGestureRecognizer.class, @selector(setState:), ^id(IMP before) {
    return ^(UIGestureRecognizer *recognizer, UIGestureRecognizerState state) {
      NSString *now = @{@(UIGestureRecognizerStateBegan): @"begins", @(UIGestureRecognizerStateEnded): @"recognizes", @(UIGestureRecognizerStateCancelled): @"is cancelled", @(UIGestureRecognizerStateFailed): @"fails"}[@(state)];
      if (touching && now) say([NSString stringWithFormat:@"  %@ %@", name(recognizer), now]);
      ((void (*)(id, SEL, UIGestureRecognizerState))before)(recognizer, @selector(setState:), state);
    };
  });
  Class handler = NSClassFromString(@"RCTSurfaceTouchHandler");
  change(handler, @selector(canBePreventedByGestureRecognizer:), ^id(IMP before) {
    return ^BOOL(UIGestureRecognizer *recognizer, UIGestureRecognizer *other) {
      BOOL can = ((BOOL (*)(id, SEL, id))before)(recognizer, @selector(canBePreventedByGestureRecognizer:), other);
      if (can) say([NSString stringWithFormat:@"  React Native gives way to %@", name(other)]);
      return can;
    };
  });
  change(handler, @selector(touchesCancelled:withEvent:), ^id(IMP before) {
    return ^(UIGestureRecognizer *recognizer, NSSet *touches, UIEvent *event) {
      say([@"  React Native loses the touch by\n    " stringByAppendingString:caller()]);
      ((void (*)(id, SEL, id, id))before)(recognizer, @selector(touchesCancelled:withEvent:), touches, event);
    };
  });
  change(handler, @selector(setEnabled:), ^id(IMP before) {
    return ^(UIGestureRecognizer *recognizer, BOOL enabled) {
      if (!enabled) say([@"  React Native is told to stop by\n    " stringByAppendingString:caller()]);
      ((void (*)(id, SEL, BOOL))before)(recognizer, @selector(setEnabled:), enabled);
    };
  });
  change(handler, @selector(reset), ^id(IMP before) {
    return ^(UIGestureRecognizer *recognizer) {
      say(@"  React Native starts over");
      ((void (*)(id, SEL))before)(recognizer, @selector(reset));
    };
  });
}

__attribute__((constructor)) static void start(void) {
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  [center addObserverForName:UIApplicationDidFinishLaunchingNotification object:nil queue:nil usingBlock:^(NSNotification *note) { listen(); }];
  for (NSNotificationName event in @[ UIApplicationWillResignActiveNotification, UIApplicationDidBecomeActiveNotification, UISceneWillDeactivateNotification, UISceneDidActivateNotification ])
    [center addObserverForName:event object:nil queue:nil usingBlock:^(NSNotification *note) { say([@"App: " stringByAppendingString:note.name]); }];
}
