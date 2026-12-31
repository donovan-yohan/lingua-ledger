# Classroom: what the teacher could see

In 0.9.0 a learner could work through an assigned lesson, miss a question and get it right on the next try. The teacher who assigned it could still see an empty list. If the learner sent a report and kept practising, the teacher saw the old answers until the learner sent another copy.

## What we got wrong

- We invented a second permission decision. Granting a teacher access to results should cover the teaching relationship. We required a separate action for each notebook and treated this assumption as a product rule.
- We checked the individual parts instead of the handoff. The command-line test posted a report for the learner. The screen test timed a lesson opened from a file. Both passed without showing that a teacher could see ordinary assigned practice.
- We added a review queue and a clock without checking what a teacher would use to plan the next lesson. Report upload time is not practice time. The last answer cannot tell a teacher about earlier misses or help.

## Release check

Start with a connected teacher and an empty history. Assign a lesson, make a mistake, and check the teacher's view **before leaving the exercise**. Finish the lesson and do a daily review. Read the result and the clock through the same teacher connection. No step in this check may send a report by hand. Check earlier editions, offline work, retries from another device and a second learner as well.

A teacher needs the recorded study day, active time, progress, and each attempt in context. Keep a mixed vocabulary round together rather than charging the whole round to every lesson. Never estimate missing time from the gap between answers. When a new exercise changes what the learner can do, check the teacher's view in the same release.
