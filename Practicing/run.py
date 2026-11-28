# ============================================================
# PYTHON LISTS AND TUPLES
# All examples from the lesson, ready to run.
# ============================================================


# ============================================================
# 1. LISTS
# ============================================================

# A list stores many items in one variable
students = ["Rahul", "Amit", "Priya", "Neha"]
print("Students:", students)

# ------------------------------------------------------------
# 1.1 Lists are ordered (indexing starts at 0)
# ------------------------------------------------------------
fruits = ["Apple", "Banana", "Mango"]
print("\nOrdered access:")
print(fruits[0])    # Apple
print(fruits[1])    # Banana
print(fruits[2])    # Mango

# ------------------------------------------------------------
# 1.2 Lists are mutable (changeable)
# ------------------------------------------------------------
fruits[1] = "Orange"
print("\nAfter replacing Banana with Orange:", fruits)

# ------------------------------------------------------------
# 1.3 Lists allow duplicate values
# ------------------------------------------------------------
numbers = [10, 20, 10, 30, 20]
print("\nDuplicates allowed:", numbers)

# ------------------------------------------------------------
# 1.4 Lists can contain different data types
# ------------------------------------------------------------
data = ["Rahul", 21, 75.5, True]
print("Mixed types:", data)

# ------------------------------------------------------------
# 1.5 Common list methods
# ------------------------------------------------------------
print("\n--- List methods ---")

# append() - adds an item at the end
numbers = [10, 20, 30]
numbers.append(40)
print("append(40):        ", numbers)   # [10, 20, 30, 40]

# insert() - adds an item at a specific position
numbers.insert(1, 15)
print("insert(1, 15):     ", numbers)   # [10, 15, 20, 30, 40]

# remove() - removes a specific item (first match)
numbers.remove(20)
print("remove(20):        ", numbers)   # [10, 15, 30, 40]

# pop() - removes an item by index (last item if no index)
removed = numbers.pop()
print("pop():             ", numbers, "| removed:", removed)  # [10, 15, 30] | removed: 40

removed = numbers.pop(0)
print("pop(0):            ", numbers, "| removed:", removed)  # [15, 30] | removed: 10

# sort() - sorts the list in place
nums = [5, 2, 9, 1, 7]
nums.sort()
print("\nsort():            ", nums)              # [1, 2, 5, 7, 9]
nums.sort()
print("sort():            ", nums)              # [1, 2, 5, 7, 9]

nums.sort(reverse=True)
print("sort(reverse=True):", nums)              # [9, 7, 5, 2, 1]

# reverse() - reverses the list in place
items = [1, 2, 3, 4, 5]
items.reverse()
print("\nreverse():         ", items)             # [5, 4, 3, 2, 1]
items.reverse()
print("reverse():         ", items)             # [5, 4, 3, 2, 1]

# clear() - removes all items
temp = [10, 20, 30]
temp.clear()
print("\nclear():           ", temp)              # []


# ============================================================
# 2. TUPLES
# ============================================================

# A tuple also stores many items, but it cannot be changed
fruits_t = ("Apple", "Banana", "Mango")
print("\nTuple:", fruits_t)

# ------------------------------------------------------------
# 2.1 Tuples are ordered
# ------------------------------------------------------------
print("fruits_t[0]:", fruits_t[0])   # Apple
print("fruits_t[1]:", fruits_t[1])   # Banana

# ------------------------------------------------------------
# 2.2 Tuples are immutable (unchangeable)
# ------------------------------------------------------------
try:
    fruits_t[1] = "Orange"
except TypeError as e:
    print("Cannot change a tuple ->", e)

# ------------------------------------------------------------
# 2.3 Tuples allow duplicate values
# ------------------------------------------------------------
numbers_t = (10, 20, 10, 30, 20)
print("Duplicates allowed:", numbers_t)

# ------------------------------------------------------------
# 2.4 Tuples can contain different data types
# ------------------------------------------------------------
data_t = ("Rahul", 21, 75.5, True)
print("Mixed types:", data_t)

# ------------------------------------------------------------
# 2.5 Common tuple methods
# ------------------------------------------------------------
print("\n--- Tuple methods ---")
nums_t = (10, 20, 10, 30, 10)
print("count(10):", nums_t.count(10))   # 3
print("index(20):", nums_t.index(20))   # 1


# ============================================================
# 3. LIST vs TUPLE (quick reminder)
# ============================================================
# List  -> [ ]  mutable    (can change)     more methods, more memory
# Tuple -> ( )  immutable  (cannot change)  fewer methods, less memory
#
# Both are ordered, allow duplicates and mixed data types.

# ------------------------------------------------------------
# Real-life example: attendance can change -> use a list
# ------------------------------------------------------------
attendance = ["Rahul", "Amit", "Priya"]
attendance.append("Neha")
print("\nAttendance:", attendance)

# ------------------------------------------------------------
# Real-life example: date of birth should not change -> use a tuple
# ------------------------------------------------------------
dob = (15, 8, 2005)
print("Date of birth:", dob)


# ============================================================
# 4. IMPORTANT CONCEPTS
# ============================================================

# ------------------------------------------------------------
# A. Negative indexing (works for lists and tuples)
# ------------------------------------------------------------
# Fresh list here, because `fruits` was changed earlier
fruits2 = ["Apple", "Banana", "Mango"]
print("\nNegative indexing:")
print(fruits2[-1])   # Mango
print(fruits2[-2])   # Banana

# ------------------------------------------------------------
# B. Slicing (start included, end excluded)
# ------------------------------------------------------------
numbers = [10, 20, 30, 40, 50]
print("\nSlice [1:4]:", numbers[1:4])   # [20, 30, 40]

# ------------------------------------------------------------
# C. Single-item tuple needs a comma
# ------------------------------------------------------------
a = (10)
print("\ntype((10)) :", type(a))    # <class 'int'>

b = (10,)
print("type((10,)):", type(b))    # <class 'tuple'>


# ============================================================
# 5. PRACTICE QUIZ - answers
# ============================================================
# Q1. Which brackets are used to create a list?      -> [ ]
# Q2. Can you change an item inside a tuple?          -> No
# Q3. Output of a = [10, 20, 30]; a[1] = 50; print(a) -> [10, 50, 30]
# Q4. Which tuple contains only one item?             -> (10,)
# Q5. Which one generally uses less memory?           -> Tuple

# Live check of Q3:
a = [10, 20, 30]
a[1] = 50
print("\nQ3 answer:", a)   # [10, 50, 30]
