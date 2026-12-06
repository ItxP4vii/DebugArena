-- ============================================================================
-- College Debugging Event - Seed Data (1st-Year Friendly Levels 1, 2, and 3)
-- ============================================================================
-- Run this AFTER running schema.sql in the Supabase SQL Editor.
-- Level 1: 5 simple HTML & CSS programs (3 HTML + 2 CSS)
-- Level 2: 5 basic C programs
-- Level 3: 5 basic Python programs
-- ============================================================================

delete from public.questions;

insert into public.questions (
  round_number,
  order_index,
  title,
  language,
  buggy_code,
  description,
  expected_output,
  accepted_answers,
  points,
  max_speed_bonus,
  time_limit_seconds
) values
-- ============================================================================
-- LEVEL 1: 5 Simple HTML & CSS Programs (3 HTML + 2 CSS)
-- ============================================================================
(
  1,
  1,
  'Broken Hyperlink Attribute',
  'html',
  E'<!DOCTYPE html>\n<html>\n<body>\n  <h2>Welcome to DebugArena</h2>\n  <a src="https://example.com">Visit Portal</a>\n</body>\n</html>',
  'The anchor tag on line 5 does not navigate when clicked because it uses "src" instead of "href". Fix line 5 so clicking "Visit Portal" opens https://example.com.',
  'Clickable hyperlink pointing to https://example.com',
  '["<a href=\"https://example.com\">Visit Portal</a>", "<a href=''https://example.com''>Visit Portal</a>", "href=\"https://example.com\"", "href=''https://example.com''"]'::jsonb,
  100,
  40,
  180
),
(
  1,
  2,
  'Card Background Property Typo',
  'css',
  E'.card {\n  width: 300px;\n  padding: 16px;\n  background-colour: #e0f2fe;\n  text-align: center;\n}',
  'The .card container stays transparent instead of showing a light-blue background (#e0f2fe) due to a spelling mistake on line 4. Fix line 4.',
  'Card displays with a light-blue (#e0f2fe) background',
  '["background-color: #e0f2fe;", "background-color:#e0f2fe;", "background-color: #e0f2fe", "background: #e0f2fe;", "background: #e0f2fe"]'::jsonb,
  100,
  40,
  180
),
(
  1,
  3,
  'Broken Image Source Attribute',
  'html',
  E'<!DOCTYPE html>\n<html>\n<body>\n  <h3>College Logo</h3>\n  <img href="logo.png" alt="College Logo">\n</body>\n</html>',
  'The image on line 5 fails to load because <img> uses "href" instead of "src". Fix line 5 so logo.png loads properly.',
  'Image element loads logo.png with alt text "College Logo"',
  '["<img src=\"logo.png\" alt=\"College Logo\">", "<img src=''logo.png'' alt=''College Logo''>", "<img src=\"logo.png\" alt=\"College Logo\" />", "src=\"logo.png\"", "src=''logo.png''"]'::jsonb,
  100,
  40,
  180
),
(
  1,
  4,
  'Missing Pixel Unit on Font Size',
  'css',
  E'.title {\n  color: #1d4ed8;\n  font-size: 24;\n  font-weight: bold;\n}',
  'The .title heading stays at default size because line 3 is missing the "px" unit on font-size. Fix line 3 so the title renders at 24px.',
  'Title renders in blue (#1d4ed8) at 24px bold',
  '["font-size: 24px;", "font-size:24px;", "font-size: 24px"]'::jsonb,
  100,
  40,
  180
),
(
  1,
  5,
  'Missing Slash in Closing Tag',
  'html',
  E'<!DOCTYPE html>\n<html>\n<body>\n  <h1>Welcome Students</h1>\n  <p>Debugging Event Level 1<p>\n</body>\n</html>',
  'The paragraph on line 5 is missing the forward slash (/) in its closing tag. Fix line 5 so the <p> tag closes properly.',
  'Properly closed paragraph: <p>Debugging Event Level 1</p>',
  '["<p>Debugging Event Level 1</p>", "</p>"]'::jsonb,
  100,
  40,
  180
),

-- ============================================================================
-- LEVEL 2: 5 Basic C Programs
-- ============================================================================
(
  2,
  1,
  'Missing Address-Of in scanf',
  'c',
  E'#include <stdio.h>\n\nint main() {\n    int num;\n    scanf("%d", num);\n    printf("Number: %d\\n", num);\n    return 0;\n}',
  'Reading an integer with scanf fails because line 5 is missing the & (address-of) operator before num. Fix line 5.',
  'Number: 42 (when input is 42)',
  '["scanf(\"%d\", &num);", "scanf(\"%d\",&num);", "&num"]'::jsonb,
  100,
  50,
  180
),
(
  2,
  2,
  'Assignment Instead of Comparison',
  'c',
  E'#include <stdio.h>\n\nint main() {\n    int x = 5;\n    if (x = 10) {\n        printf("x is 10\\n");\n    } else {\n        printf("x is not 10\\n");\n    }\n    return 0;\n}',
  'The program prints "x is 10" even though x is 5, because line 5 uses assignment (=) instead of equality (==). Fix line 5.',
  'x is not 10',
  '["if (x == 10) {", "if(x == 10) {", "if(x==10){", "if (x == 10)", "x == 10"]'::jsonb,
  100,
  50,
  180
),
(
  2,
  3,
  'Missing Semicolon in Statement',
  'c',
  E'#include <stdio.h>\n\nint main() {\n    int a = 10, b = 20;\n    int sum = a + b\n    printf("%d\\n", sum);\n    return 0;\n}',
  'The program fails to compile because line 5 is missing a semicolon (;) at the end of the statement. Fix line 5 so it prints 30.',
  '30',
  '["int sum = a + b;", "int sum = a+b;", "sum = a + b;"]'::jsonb,
  100,
  50,
  180
),
(
  2,
  4,
  'Stray Semicolon in For-Loop',
  'c',
  E'#include <stdio.h>\n\nint main() {\n    int sum = 0;\n    for (int i = 1; i <= 5; i++); {\n        sum += i;\n    }\n    printf("%d\\n", sum);\n    return 0;\n}',
  'Line 5 has an extra semicolon right after the for-loop parentheses, breaking the loop. Remove that extra semicolon on line 5 so sum equals 15.',
  '15',
  '["for (int i = 1; i <= 5; i++) {", "for(int i = 1; i <= 5; i++) {", "for(int i=1;i<=5;i++){", "for (int i = 1; i <= 5; i++)"]'::jsonb,
  100,
  50,
  180
),
(
  2,
  5,
  'Array Out-of-Bounds Loop',
  'c',
  E'#include <stdio.h>\n\nint main() {\n    int arr[4] = {10, 20, 30, 40};\n    int sum = 0;\n    for (int i = 0; i <= 4; i++) {\n        sum += arr[i];\n    }\n    printf("%d\\n", sum);\n    return 0;\n}',
  'An array of size 4 has indices 0 to 3, but line 6 loops up to i <= 4. Fix line 6 so the loop stays inside the array and prints 100.',
  '100',
  '["for (int i = 0; i < 4; i++) {", "for (int i = 0; i <= 3; i++) {", "for(int i = 0; i < 4; i++) {", "for(int i=0;i<4;i++){", "i < 4"]'::jsonb,
  120,
  50,
  180
),

-- ============================================================================
-- LEVEL 3: 5 Simple Python Programs
-- ============================================================================
(
  3,
  1,
  'Off-by-One Loop Sum',
  'python',
  E'def sum_to_n(n):\n    total = 0\n    for i in range(1, n):\n        total += i\n    return total\n\nprint(sum_to_n(5))',
  'sum_to_n(5) should add 1 + 2 + 3 + 4 + 5 = 15, but range(1, n) stops at 4 and prints 10. Fix line 3 so n is included.',
  '15',
  '["for i in range(1, n + 1):", "for i in range(1, n+1):", "range(1, n + 1)", "range(1, n+1)"]'::jsonb,
  100,
  50,
  180
),
(
  3,
  2,
  'Even Number Check Bug',
  'python',
  E'nums = [1, 2, 3, 4, 5, 6]\nfor n in nums:\n    if n % 2 == 1:\n        print(n)',
  'This loop should print only the even numbers (2, 4, 6), but line 3 currently checks for odd numbers (remainder 1). Fix line 3.',
  E'2\n4\n6',
  '["if n % 2 == 0:", "if n%2 == 0:", "if n % 2 == 0", "n % 2 == 0"]'::jsonb,
  100,
  50,
  180
),
(
  3,
  3,
  'String and Integer TypeError',
  'python',
  E'name = "Riya"\nage = 18\nprint("Name: " + name + ", Age: " + age)',
  'Running this code gives a TypeError because you cannot join a string and an integer directly with +. Fix line 3 using str(age) so it prints "Name: Riya, Age: 18".',
  'Name: Riya, Age: 18',
  '["print(\"Name: \" + name + \", Age: \" + str(age))", "print(''Name: '' + name + '', Age: '' + str(age))", "print(f\"Name: {name}, Age: {age}\")", "print(f''Name: {name}, Age: {age}'')", "print(\"Name:\", name, \", Age:\", age)", "str(age)"]'::jsonb,
  100,
  50,
  180
),
(
  3,
  4,
  'Reversed Comparison for Maximum',
  'python',
  E'marks = [45, 82, 67, 91, 54]\nhighest = marks[0]\nfor m in marks:\n    if m < highest:\n        highest = m\nprint(highest)',
  'The program prints the lowest mark (45) instead of the highest mark (91) because the comparison sign on line 4 is backwards. Fix line 4.',
  '91',
  '["if m > highest:", "if m>highest:", "if m > highest", "m > highest"]'::jsonb,
  100,
  50,
  180
),
(
  3,
  5,
  'Missing Colon in Function',
  'python',
  E'def greet(name)\n    print("Hello " + name)\n\ngreet("Alex")',
  'Running this code raises a SyntaxError on line 1 because the function header is missing a colon (:). Fix line 1 so it prints "Hello Alex".',
  'Hello Alex',
  '["def greet(name):", "def greet(name) :"]'::jsonb,
  100,
  50,
  180
);
